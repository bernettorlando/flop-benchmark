import torch
import matplotlib.pyplot as plt
import numpy as np
from triton.testing import do_bench

def get_flops(N, get_kernels=False):
    A = torch.randn(N, N, device='cuda', dtype=torch.float16)
    B = torch.randn(N, N, device='cuda', dtype=torch.float16)

    def f():
        return torch.mm(A, B)

    if get_kernels:
        with torch.profiler.profile() as prof:
            f()

        for e in prof.events():
            if "gemm" in e.name or "triton" in e.name or "gemv" in e.name:
                print(f"{N}: {e.name}")
                timer = e.cuda_time/1e3
    
    timer = do_bench(f)
    iters_per_second = 1e3/timer
    flops = A.shape[0] * A.shape[1] * B.shape[1] * 2
    flops_achieved = iters_per_second * flops/1e12
    
    return flops_achieved

# Collect data for plotting
sizes = []
tflops = []

# Test a range of matrix sizes (using larger steps for efficiency)
test_sizes = list(range(1, 4096))

print("Running benchmark...")
for N in test_sizes:
    tf_performance = get_flops(N)
    sizes.append(N)
    tflops.append(tf_performance)
    print(f"{N}: {tf_performance:.2f}TF/s")

# Create color mapping based on divisibility (higher number takes precedence)
def get_color(n):
    if n % 32 == 0:
        return 'red'
    elif n % 16 == 0:
        return 'orange' 
    elif n % 8 == 0:
        return 'green'
    elif n % 2 == 0:
        return 'blue'
    else:
        return 'gray'

colors = [get_color(n) for n in sizes]

# Create the scatter plot
plt.figure(figsize=(12, 8))
scatter = plt.scatter(sizes, tflops, c=colors, s=20, alpha=0.7)

# Add vertical lines at multiples of 128
for size in sizes:
    if size % 128 == 0:
        plt.axvline(x=size, color='black', linestyle='--', alpha=0.3, linewidth=1)

plt.xlabel('Matrix Size (N x N)', fontsize=12)
plt.ylabel('Performance (TFLOPS)', fontsize=12)
plt.title('Matrix Multiplication Performance vs Matrix Size\n(PyTorch on CUDA, FP16)', fontsize=14)
plt.grid(True, alpha=0.3)
# plt.xscale('log')
# plt.yscale('log')

# Add legend for colors
from matplotlib.patches import Patch
legend_elements = [
    Patch(facecolor='red', label='Divisible by 32'),
    Patch(facecolor='orange', label='Divisible by 16'),
    Patch(facecolor='green', label='Divisible by 8'),
    Patch(facecolor='blue', label='Divisible by 2'),
    Patch(facecolor='gray', label='Odd numbers')
]
plt.legend(handles=legend_elements, loc='upper left')

# Add some annotations
max_idx = np.argmax(tflops)
plt.annotate(f'Peak: {tflops[max_idx]:.2f} TFLOPS\nat {sizes[max_idx]}x{sizes[max_idx]}',
             xy=(sizes[max_idx], tflops[max_idx]),
             xytext=(sizes[max_idx]*2, tflops[max_idx]*0.5),
             arrowprops=dict(arrowstyle='->', color='darkred'),
             fontsize=10, color='darkred')

plt.tight_layout()
plt.show()

# Print summary statistics
print(f"\nSummary:")
print(f"Peak performance: {max(tflops):.2f} TFLOPS at matrix size {sizes[np.argmax(tflops)]}x{sizes[np.argmax(tflops)]}")
print(f"Average performance: {np.mean(tflops):.2f} TFLOPS")
print(f"Performance at 1024x1024: {tflops[sizes.index(1024) if 1024 in sizes else -1]:.2f} TFLOPS")

# Optional: Save data to file
save_data = input("\nSave benchmark data to CSV? (y/n): ").lower() == 'y'
if save_data:
    import pandas as pd
    df = pd.DataFrame({'Matrix_Size': sizes, 'TFLOPS': tflops})
    df.to_csv('matmul_benchmark.csv', index=False)
    print("Data saved to 'matmul_benchmark.csv'")
