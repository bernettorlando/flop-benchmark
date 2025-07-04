import jax
import jax.numpy as jnp
import matplotlib.pyplot as plt
import numpy as np
import time
from jax import jit

def setup_tpu():
    """Initialize TPU if available, otherwise fall back to CPU/GPU"""
    try:
        # For TPU, you might need to set up TPU initialization
        # This depends on your TPU environment (Colab, Cloud TPU, etc.)
        print(f"JAX devices: {jax.devices()}")
        print(f"JAX default backend: {jax.default_backend()}")
        return True
    except Exception as e:
        print(f"TPU setup warning: {e}")
        return False

def benchmark_function(func, warmup_runs=5, test_runs=10):
    """Custom benchmarking function for JAX/TPU"""
    # Warmup runs
    for _ in range(warmup_runs):
        result = func()
        result.block_until_ready()  # Important for accurate timing with JAX

    # Timed runs
    times = []
    for _ in range(test_runs):
        start_time = time.perf_counter()
        result = func()
        result.block_until_ready()  # Wait for computation to complete
        end_time = time.perf_counter()
        times.append((end_time - start_time) * 1000)  # Convert to milliseconds

    return np.mean(times)

def get_flops_tpu(N, dtype=jnp.float16):
    """Calculate TFLOPS for matrix multiplication on TPU"""
    # Create random matrices
    key = jax.random.PRNGKey(42)
    key1, key2 = jax.random.split(key)

    A = jax.random.normal(key1, (N, N), dtype=dtype)
    B = jax.random.normal(key2, (N, N), dtype=dtype)

    # JIT compile the matrix multiplication for optimal performance
    @jit
    def matmul_func():
        return jnp.dot(A, B)

    # Run initial computation to trigger compilation
    _ = matmul_func()

    # Benchmark the function
    timer_ms = benchmark_function(matmul_func)

    # Calculate FLOPS
    # Matrix multiplication A(NxN) @ B(NxN) requires N^3 multiply-add operations
    # Each multiply-add counts as 2 FLOPs
    flops = N * N * N * 2

    # Convert to TFLOPS
    flops_per_second = flops / (timer_ms / 1000)  # Convert ms to seconds
    tflops = flops_per_second / 1e12

    return tflops, timer_ms

def get_memory_info():
    """Get TPU memory information if available"""
    try:
        devices = jax.devices()
        if devices:
            device = devices[0]
            # For TPU, memory info might not be directly available
            print(f"Primary device: {device}")
            return str(device)
    except:
        return "Unknown device"

def main():
    print("Setting up TPU/XLA environment...")
    setup_tpu()
    print(f"Device info: {get_memory_info()}")

    # Collect data for plotting
    sizes = []
    tflops = []
    timings = []

    # Test matrix sizes - adjusted for TPU (typically works better with larger, more aligned sizes)
    # TPUs are optimized for larger workloads, so we focus on bigger matrices
    test_sizes = list(range(64, 2048, 32)) + list(range(2048, 4096, 128)) + list(range(4096, 16384, 256))

    print("Running TPU benchmark...")
    print("Note: First few iterations may be slower due to XLA compilation")

    for i, N in enumerate(test_sizes):
        try:
            tf_performance, timing = get_flops_tpu(N)
            sizes.append(N)
            tflops.append(tf_performance)
            timings.append(timing)

            print(f"Size {N:4d}x{N:4d}: {tf_performance:6.2f} TFLOPS ({timing:7.2f} ms)")

            # Optional: Add a small delay to prevent overwhelming the TPU
            if i % 10 == 0 and i > 0:
                time.sleep(0.1)

        except Exception as e:
            print(f"Error at size {N}: {e}")
            continue

    if not sizes:
        print("No successful benchmarks. Check your TPU setup.")
        return

    # Create color mapping based on divisibility
    def get_color(n):
        if n % 128 == 0:
            return 'red'
        elif n % 64 == 0:
            return 'orange'
        elif n % 32 == 0:
            return 'green'
        elif n % 16 == 0:
            return 'blue'
        else:
            return 'gray'

    colors = [get_color(n) for n in sizes]

    # Create the plots
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 10))

    # TFLOPS plot
    scatter1 = ax1.scatter(sizes, tflops, c=colors, s=20, alpha=0.7)

    # Add vertical lines at multiples of 256 (more relevant for TPU)
    for size in sizes:
        if size % 256 == 0:
            ax1.axvline(x=size, color='black', linestyle='--', alpha=0.3, linewidth=1)

    ax1.set_xlabel('Matrix Size (N x N)', fontsize=12)
    ax1.set_ylabel('Performance (TFLOPS)', fontsize=12)
    ax1.set_title('Matrix Multiplication Performance vs Matrix Size\n(JAX on TPU/XLA, FP16)', fontsize=14)
    ax1.grid(True, alpha=0.3)

    # Timing plot
    ax2.scatter(sizes, timings, c=colors, s=20, alpha=0.7)
    ax2.set_xlabel('Matrix Size (N x N)', fontsize=12)
    ax2.set_ylabel('Time (ms)', fontsize=12)
    ax2.set_title('Matrix Multiplication Timing vs Matrix Size', fontsize=12)
    ax2.grid(True, alpha=0.3)
    ax2.set_yscale('log')

    # Add legend for colors
    from matplotlib.patches import Patch
    legend_elements = [
        Patch(facecolor='red', label='Divisible by 128'),
        Patch(facecolor='orange', label='Divisible by 64'),
        Patch(facecolor='green', label='Divisible by 32'),
        Patch(facecolor='blue', label='Divisible by 16'),
        Patch(facecolor='gray', label='Other')
    ]
    ax1.legend(handles=legend_elements, loc='upper left')

    plt.tight_layout()
    plt.show()

    # Print summary statistics
    max_idx = np.argmax(tflops)
    print(f"\nSummary:")
    print(f"Peak performance: {max(tflops):.2f} TFLOPS at matrix size {sizes[max_idx]}x{sizes[max_idx]}")
    print(f"Average performance: {np.mean(tflops):.2f} TFLOPS")

    # Find performance at common sizes
    common_sizes = [512, 1024, 2048]
    for target_size in common_sizes:
        if target_size in sizes:
            idx = sizes.index(target_size)
            print(f"Performance at {target_size}x{target_size}: {tflops[idx]:.2f} TFLOPS")

    # Additional TPU-specific insights
    print(f"\nTPU-specific insights:")
    print(f"Best performing sizes (top 5):")
    top_indices = np.argsort(tflops)[-5:][::-1]
    for idx in top_indices:
        print(f"  {sizes[idx]}x{sizes[idx]}: {tflops[idx]:.2f} TFLOPS")

if __name__ == "__main__":
    main()
