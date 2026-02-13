"""
Actor & Component System - Maps to OpenClaw's Actor/ActorController architecture.

In OpenClaw, game entities follow an Entity-Component pattern:
  - An Actor is a container identified by a unique ID
  - Components add behavior: RenderComponent, PhysicsComponent,
    AnimationComponent, AIComponent, etc.
  - Actors are created from XML definitions (data-driven design)

OpenClaw key classes:
  - Actor: Base entity container
  - ActorComponent: Base class for all components
  - ActorFactory: Creates actors from XML definitions

MinClaw simplifies this while preserving the architectural pattern.
"""

from __future__ import annotations
from typing import Optional


# Global actor ID counter (OpenClaw uses a similar incrementing ID system)
_next_actor_id = 0


def _generate_actor_id() -> int:
    global _next_actor_id
    _next_actor_id += 1
    return _next_actor_id


class Component:
    """Base class for all actor components.

    OpenClaw equivalent: ActorComponent
    Each component adds a specific capability to an actor.

    In OpenClaw, components include:
      - RenderComponent (sprite rendering)
      - PhysicsComponent (Box2D body)
      - AnimationComponent (frame-based animation)
      - PositionComponent (world position)
      - AIComponent (enemy behavior)
      - LifeComponent (health/damage)
    """

    def __init__(self):
        self.owner: Optional[Actor] = None

    def update(self, dt: float):
        """Called each frame. dt = delta time in seconds."""
        pass


class PositionComponent(Component):
    """Tracks world position and facing direction.

    OpenClaw equivalent: PositionComponent
    Every actor that exists in the game world has one of these.
    """

    def __init__(self, x: float = 0, y: float = 0):
        super().__init__()
        self.x = x
        self.y = y
        self.facing_right = True  # Direction the actor faces


class PhysicsComponent(Component):
    """Simplified physics body.

    OpenClaw equivalent: PhysicsComponent (wraps a Box2D body)

    In OpenClaw, this component creates a Box2D body with fixtures,
    handles gravity, and manages collision filtering via categories/masks.
    Here we use simple AABB (Axis-Aligned Bounding Box) collision.
    """

    def __init__(self, width: float, height: float,
                 has_gravity: bool = True,
                 is_static: bool = False,
                 is_sensor: bool = False):
        super().__init__()
        self.width = width
        self.height = height
        self.vel_x = 0.0  # Velocity X
        self.vel_y = 0.0  # Velocity Y
        self.has_gravity = has_gravity
        self.is_static = is_static  # Static bodies don't move (platforms, walls)
        self.is_sensor = is_sensor  # Sensors detect overlap but don't block
        self.on_ground = False  # Grounded flag for jump logic

    @property
    def rect(self) -> tuple[float, float, float, float]:
        """Get AABB as (x, y, width, height) using owner's position."""
        pos = self.owner.get_component(PositionComponent)
        return (pos.x, pos.y, self.width, self.height)


class RenderComponent(Component):
    """Visual representation of an actor.

    OpenClaw equivalent: ActorRenderComponent
    In OpenClaw, this manages sprites loaded from the CLAW.REZ archive
    and handles animation frames. Here we use colored rectangles.
    """

    def __init__(self, width: float, height: float,
                 color: tuple = (255, 255, 255)):
        super().__init__()
        self.width = width
        self.height = height
        self.color = color
        self.visible = True


class HealthComponent(Component):
    """Tracks health and handles damage/death.

    OpenClaw equivalent: LifeComponent
    In OpenClaw, Captain Claw starts with health and lives.
    Enemies also have health that decreases when attacked.
    """

    def __init__(self, max_health: int = 100):
        super().__init__()
        self.max_health = max_health
        self.health = max_health
        self.alive = True

    def take_damage(self, amount: int):
        self.health = max(0, self.health - amount)
        if self.health <= 0:
            self.alive = False


class Actor:
    """A game entity composed of components.

    OpenClaw equivalent: Actor class
    An Actor is just an ID + a bag of components. All behavior comes from
    the components attached to it. This is the Entity-Component pattern
    that OpenClaw uses for everything: the player, enemies, platforms,
    pickups, projectiles, checkpoints, etc.

    Example:
        player = Actor("Player")
        player.add_component(PositionComponent(100, 200))
        player.add_component(PhysicsComponent(32, 64))
        player.add_component(RenderComponent(32, 64, (0, 100, 255)))
    """

    def __init__(self, name: str = "Actor"):
        self.id = _generate_actor_id()
        self.name = name
        self.components: dict[type, Component] = {}
        self.active = True  # Inactive actors are removed next frame
        self.tag = ""  # For identifying actor type: "player", "enemy", etc.

    def add_component(self, component: Component) -> Component:
        """Attach a component to this actor."""
        component.owner = self
        self.components[type(component)] = component
        return component

    def get_component(self, component_type: type) -> Optional[Component]:
        """Retrieve a component by its type.

        In OpenClaw, this is templated: actor->GetComponent<PhysicsComponent>()
        """
        return self.components.get(component_type)

    def has_component(self, component_type: type) -> bool:
        return component_type in self.components

    def update(self, dt: float):
        """Update all components. Called each frame by the game loop."""
        if not self.active:
            return
        for component in self.components.values():
            component.update(dt)
