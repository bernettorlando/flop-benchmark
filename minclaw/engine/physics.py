"""
Physics System - Simplified version of OpenClaw's Box2D integration.

In OpenClaw, physics is handled by Box2D, a full-featured 2D physics engine:
  - Rigid bodies (dynamic, static, kinematic)
  - Collision shapes (polygons, circles, edges)
  - Contact filtering (collision categories and masks)
  - Joints (for moving platforms, etc.)
  - Raycasting (for line-of-sight checks)

The physics world in OpenClaw:
  - ClawPhysics class wraps Box2D's b2World
  - Actors with PhysicsComponent get a Box2D body
  - Collision callbacks trigger game events (damage, pickups, etc.)
  - Gravity pulls dynamic bodies downward

MinClaw replaces all of this with simple AABB collision detection and
basic Euler integration. This captures the essential concepts:
  1. Gravity pulls things down
  2. Objects have bounding boxes
  3. When boxes overlap, we resolve the collision
  4. Some objects are "sensors" (trigger overlap events, don't block)
"""

from engine.actor import Actor, PositionComponent, PhysicsComponent


# Physics constants (OpenClaw uses Box2D's tunable gravity vector)
GRAVITY = 980.0  # Pixels/sec^2 (downward)


class Collision:
    """Represents a detected collision between two actors.

    In OpenClaw, Box2D fires contact callbacks (BeginContact, EndContact)
    which are routed through the physics system to the game logic.
    """

    def __init__(self, actor_a: Actor, actor_b: Actor):
        self.actor_a = actor_a
        self.actor_b = actor_b


def aabb_overlap(ax, ay, aw, ah, bx, by, bw, bh) -> bool:
    """Axis-Aligned Bounding Box overlap test.

    This is the simplest collision detection method. Box2D uses a more
    sophisticated broad-phase (dynamic AABB tree) + narrow-phase (GJK/SAT)
    approach, but AABB is sufficient for a tile-based platformer.
    """
    return (ax < bx + bw and ax + aw > bx and
            ay < by + bh and ay + ah > by)


class PhysicsWorld:
    """Manages physics simulation for all actors.

    OpenClaw equivalent: ClawPhysics (wraps b2World)

    The physics step in OpenClaw:
      1. Box2D steps the simulation (applies forces, integrates velocities)
      2. Contact listener fires collision callbacks
      3. Game logic responds to collisions (via events)

    MinClaw's simplified step:
      1. Apply gravity to dynamic bodies
      2. Integrate velocity -> position (Euler method)
      3. Check AABB overlaps between all actor pairs
      4. Resolve solid collisions (push objects apart)
      5. Return sensor overlaps for game logic to handle
    """

    def __init__(self):
        self.gravity = GRAVITY
        self.actors: list[Actor] = []

    def add_actor(self, actor: Actor):
        if actor.get_component(PhysicsComponent):
            self.actors.append(actor)

    def remove_actor(self, actor: Actor):
        self.actors = [a for a in self.actors if a.id != actor.id]

    def step(self, dt: float) -> list[Collision]:
        """Run one physics step. Returns list of sensor collisions.

        In OpenClaw, Box2D's World::Step() does all of this internally.
        Here we do it manually for educational clarity.
        """
        collisions = []

        # --- Phase 1: Apply gravity and integrate velocity ---
        # (OpenClaw: Box2D applies gravity to all dynamic bodies automatically)
        for actor in self.actors:
            if not actor.active:
                continue
            phys = actor.get_component(PhysicsComponent)
            pos = actor.get_component(PositionComponent)
            if not phys or not pos or phys.is_static:
                continue

            # Apply gravity (only if not on ground)
            if phys.has_gravity:
                phys.vel_y += self.gravity * dt

            # Euler integration: position += velocity * dt
            pos.x += phys.vel_x * dt
            pos.y += phys.vel_y * dt

        # --- Phase 2: Collision detection & resolution ---
        # Reset ground flags before collision checks
        for actor in self.actors:
            phys = actor.get_component(PhysicsComponent)
            if phys and not phys.is_static:
                phys.on_ground = False

        # Check all pairs (OpenClaw: Box2D uses a broad-phase AABB tree
        # for O(n log n) performance. Our O(n^2) is fine for small levels.)
        for i, actor_a in enumerate(self.actors):
            if not actor_a.active:
                continue
            phys_a = actor_a.get_component(PhysicsComponent)
            pos_a = actor_a.get_component(PositionComponent)
            if not phys_a or not pos_a:
                continue

            for actor_b in self.actors[i + 1:]:
                if not actor_b.active:
                    continue
                phys_b = actor_b.get_component(PhysicsComponent)
                pos_b = actor_b.get_component(PositionComponent)
                if not phys_b or not pos_b:
                    continue

                # Skip static-static pairs (they never collide in Box2D either)
                if phys_a.is_static and phys_b.is_static:
                    continue

                # AABB overlap test
                if not aabb_overlap(pos_a.x, pos_a.y, phys_a.width, phys_a.height,
                                    pos_b.x, pos_b.y, phys_b.width, phys_b.height):
                    continue

                # Sensor collision: detect but don't resolve
                # (OpenClaw uses Box2D sensors for pickups, trigger zones, etc.)
                if phys_a.is_sensor or phys_b.is_sensor:
                    collisions.append(Collision(actor_a, actor_b))
                    continue

                # Solid collision resolution
                # Determine which is dynamic and which is static
                if phys_a.is_static:
                    self._resolve_collision(actor_b, phys_b, pos_b,
                                            actor_a, phys_a, pos_a)
                elif phys_b.is_static:
                    self._resolve_collision(actor_a, phys_a, pos_a,
                                            actor_b, phys_b, pos_b)
                else:
                    # Both dynamic - record collision for game logic
                    collisions.append(Collision(actor_a, actor_b))

        return collisions

    def _resolve_collision(self, dyn_actor, dyn_phys, dyn_pos,
                           stat_actor, stat_phys, stat_pos):
        """Push a dynamic body out of a static body (collision resolution).

        In Box2D, the solver iteratively resolves contacts using impulses.
        Here we use simple position correction: find the smallest overlap
        axis and push the dynamic body out along that axis.

        This is the "minimum translation vector" (MTV) approach.
        """
        # Calculate overlap on each axis
        overlap_left = (dyn_pos.x + dyn_phys.width) - stat_pos.x
        overlap_right = (stat_pos.x + stat_phys.width) - dyn_pos.x
        overlap_top = (dyn_pos.y + dyn_phys.height) - stat_pos.y
        overlap_bottom = (stat_pos.y + stat_phys.height) - dyn_pos.y

        # Find minimum overlap axis (MTV)
        min_overlap = min(overlap_left, overlap_right, overlap_top, overlap_bottom)

        if min_overlap == overlap_top:
            # Landing on top of platform
            dyn_pos.y = stat_pos.y - dyn_phys.height
            dyn_phys.vel_y = 0
            dyn_phys.on_ground = True
        elif min_overlap == overlap_bottom:
            # Hitting head on ceiling
            dyn_pos.y = stat_pos.y + stat_phys.height
            dyn_phys.vel_y = 0
        elif min_overlap == overlap_left:
            # Hitting right side of dynamic against left side of static
            dyn_pos.x = stat_pos.x - dyn_phys.width
            dyn_phys.vel_x = 0
        elif min_overlap == overlap_right:
            # Hitting left side of dynamic against right side of static
            dyn_pos.x = stat_pos.x + stat_phys.width
            dyn_phys.vel_x = 0
