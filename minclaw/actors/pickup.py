"""
Pickup Actors - Maps to OpenClaw's collectible items.

In OpenClaw, the original Captain Claw has many pickup types:
  - Treasure: Coins, gems, rings, crowns, scepters, crosses
    (different point values: 100, 500, 1000, 2500, 5000, 10000)
  - Health: Food items (bread, cheese, chicken, etc.)
  - Ammo: Pistol bullets, magic claw charges, dynamite sticks
  - Powerups: Catnip (invincibility), Ghost (invisibility)
  - Map pieces: 1 piece per level to unlock boss fight
  - Extra lives: Captain Claw figurines
  - End level: The level-specific gem that triggers completion

Pickups in OpenClaw are actors with:
  - TreasurePickupComponent or HealthPickupComponent
  - PhysicsComponent configured as a sensor (detect overlap, don't block)
  - AnimationComponent (sparkle, rotate, etc.)
  - A sound effect on pickup

MinClaw implements treasure and health pickups as sensor actors.
"""

from engine.actor import (
    Actor, PositionComponent, PhysicsComponent, RenderComponent
)
from engine.events import EventBus, Event
from engine.physics import aabb_overlap


# Pickup constants
PICKUP_SIZE = 20

# Pickup type definitions
TREASURE_COLOR = (255, 215, 0)    # Gold
HEALTH_COLOR = (50, 220, 50)      # Green
GOAL_COLOR = (255, 255, 100)      # Bright yellow


def create_treasure(x: float, y: float, value: int = 100) -> Actor:
    """Create a treasure pickup actor.

    OpenClaw equivalent: TreasurePickupComponent-based actors.
    In OpenClaw, treasures are defined in the level's WWD data with
    a specific treasure type that determines sprite and point value.
    """
    treasure = Actor(f"Treasure_{value}")
    treasure.tag = "treasure"

    treasure.add_component(PositionComponent(x, y))
    # Sensor = detects overlap but doesn't block movement
    # (Same concept as Box2D sensors in OpenClaw)
    treasure.add_component(PhysicsComponent(
        PICKUP_SIZE, PICKUP_SIZE,
        has_gravity=False,
        is_static=True,
        is_sensor=True
    ))
    treasure.add_component(RenderComponent(
        PICKUP_SIZE, PICKUP_SIZE,
        color=TREASURE_COLOR
    ))

    # Store pickup value as a simple attribute
    treasure.pickup_value = value
    return treasure


def create_health_pickup(x: float, y: float, amount: int = 25) -> Actor:
    """Create a health pickup actor.

    OpenClaw equivalent: Health/food pickup actors.
    In the original game, these are food items scattered through levels.
    """
    health = Actor("HealthPickup")
    health.tag = "health_pickup"

    health.add_component(PositionComponent(x, y))
    health.add_component(PhysicsComponent(
        PICKUP_SIZE, PICKUP_SIZE,
        has_gravity=False,
        is_static=True,
        is_sensor=True
    ))
    health.add_component(RenderComponent(
        PICKUP_SIZE, PICKUP_SIZE,
        color=HEALTH_COLOR
    ))

    health.heal_amount = amount
    return health


def create_goal(x: float, y: float) -> Actor:
    """Create the level exit/goal actor.

    OpenClaw equivalent: The end-of-level gem + trigger zone.
    In OpenClaw, reaching the level's gem triggers a completion
    animation and transitions to the next level.
    """
    goal = Actor("Goal")
    goal.tag = "goal"

    goal.add_component(PositionComponent(x, y))
    goal.add_component(PhysicsComponent(
        PICKUP_SIZE * 2, PICKUP_SIZE * 2,
        has_gravity=False,
        is_static=True,
        is_sensor=True
    ))
    goal.add_component(RenderComponent(
        PICKUP_SIZE * 2, PICKUP_SIZE * 2,
        color=GOAL_COLOR
    ))

    return goal


def check_player_pickup(player: Actor, pickup: Actor,
                        event_bus: EventBus) -> bool:
    """Check if the player overlaps a pickup and collect it.

    OpenClaw equivalent: Contact callback between player and pickup sensor.
    In OpenClaw, when the player's physics body overlaps a pickup's
    sensor, the pickup component fires a collection event and
    destroys itself.

    Returns True if the pickup was collected.
    """
    if not pickup.active:
        return False

    p_pos = player.get_component(PositionComponent)
    p_phys = player.get_component(PhysicsComponent)
    pk_pos = pickup.get_component(PositionComponent)
    pk_phys = pickup.get_component(PhysicsComponent)

    if not aabb_overlap(p_pos.x, p_pos.y, p_phys.width, p_phys.height,
                        pk_pos.x, pk_pos.y, pk_phys.width, pk_phys.height):
        return False

    # Collect based on pickup type
    if pickup.tag == "treasure":
        event_bus.publish(Event("pickup_treasure", {
            "value": getattr(pickup, "pickup_value", 100)
        }))
        pickup.active = False
        return True

    elif pickup.tag == "health_pickup":
        event_bus.publish(Event("pickup_health", {
            "amount": getattr(pickup, "heal_amount", 25)
        }))
        pickup.active = False
        return True

    elif pickup.tag == "goal":
        event_bus.publish(Event("level_complete", {}))
        return True

    return False
