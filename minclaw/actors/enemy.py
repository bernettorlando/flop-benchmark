"""
Enemy Actor - Maps to OpenClaw's enemy types.

In OpenClaw, enemies use an AI component system:
  - PatrolEnemyAIStateComponent: Walk back and forth on a platform
  - DuckMeleeAttackAIStateComponent: Melee attack when player is close
  - RangedAttackAIStateComponent: Shoot projectiles at the player
  - DiveAttackAIStateComponent: Diving bird enemies

Enemy types in the original Captain Claw include:
  Level 1: Officer (sword), Soldier (pistol), Rat
  Level 2: Robber Thief, Cutthroat
  Level 3: Town Guard (pistol + sword)
  ... and many more across 14 levels

Each enemy has:
  - Health (LifeComponent)
  - AI behavior (AIComponent with state machine)
  - Physics body (PhysicsComponent)
  - Collision damage rect
  - Death animation and loot drops

MinClaw implements a basic patrol enemy that walks back and forth
and damages the player on contact.
"""

from engine.actor import (
    Actor, PositionComponent, PhysicsComponent,
    RenderComponent, HealthComponent, Component
)
from engine.events import EventBus, Event
from engine.physics import aabb_overlap


# Enemy constants
ENEMY_WIDTH = 24
ENEMY_HEIGHT = 32
PATROL_SPEED = 60.0     # Pixels/sec
CONTACT_DAMAGE = 10
DAMAGE_COOLDOWN = 1.0   # Seconds between damage ticks


class AIComponent(Component):
    """Simple patrol AI.

    OpenClaw equivalent: PatrolEnemyAIStateComponent
    In OpenClaw, enemy AI uses a state machine with states like:
      - Patrol (walk between two points)
      - TakeDamage (flinch animation)
      - MeleeAttack (swing weapon)
      - RangedAttack (fire projectile)
      - Death (death animation, drop loot)

    MinClaw's AI simply walks left/right, reversing at patrol boundaries.
    """

    def __init__(self, patrol_distance: float = 128):
        super().__init__()
        self.patrol_distance = patrol_distance
        self.start_x = 0.0
        self.direction = 1  # 1 = right, -1 = left
        self.initialized = False
        self.damage_timer = 0.0

    def update(self, dt: float):
        pos = self.owner.get_component(PositionComponent)
        phys = self.owner.get_component(PhysicsComponent)
        health = self.owner.get_component(HealthComponent)

        if not health.alive:
            self.owner.active = False
            return

        # Record starting position on first update
        if not self.initialized:
            self.start_x = pos.x
            self.initialized = True

        # Tick damage cooldown
        if self.damage_timer > 0:
            self.damage_timer -= dt

        # Patrol movement: walk back and forth
        phys.vel_x = PATROL_SPEED * self.direction

        # Reverse direction at patrol bounds
        if pos.x > self.start_x + self.patrol_distance:
            self.direction = -1
            pos.facing_right = False
        elif pos.x < self.start_x:
            self.direction = 1
            pos.facing_right = True


def create_enemy(x: float, y: float, event_bus: EventBus,
                 patrol_distance: float = 128) -> Actor:
    """Factory function to create an enemy actor.

    OpenClaw equivalent: ActorFactory creating enemies from XML definitions.
    In OpenClaw, each level's WWD file specifies enemy placements with
    properties like patrol range, weapon type, and health.
    """
    enemy = Actor("Enemy")
    enemy.tag = "enemy"

    enemy.add_component(PositionComponent(x, y))
    enemy.add_component(PhysicsComponent(
        ENEMY_WIDTH, ENEMY_HEIGHT,
        has_gravity=True,
        is_static=False
    ))
    enemy.add_component(RenderComponent(
        ENEMY_WIDTH, ENEMY_HEIGHT,
        color=(220, 50, 50)  # Red for enemies
    ))
    enemy.add_component(HealthComponent(50))
    enemy.add_component(AIComponent(patrol_distance))

    return enemy


def check_enemy_player_contact(enemy: Actor, player: Actor,
                                event_bus: EventBus):
    """Check if enemy is touching the player and deal contact damage.

    In OpenClaw, this is handled by Box2D contact callbacks.
    The collision listener detects overlap between the enemy's
    damage rect and the player's hitbox, then fires a damage event.
    """
    ai = enemy.get_component(AIComponent)
    if not ai or ai.damage_timer > 0:
        return

    e_pos = enemy.get_component(PositionComponent)
    e_phys = enemy.get_component(PhysicsComponent)
    p_pos = player.get_component(PositionComponent)
    p_phys = player.get_component(PhysicsComponent)

    if aabb_overlap(e_pos.x, e_pos.y, e_phys.width, e_phys.height,
                    p_pos.x, p_pos.y, p_phys.width, p_phys.height):
        ai.damage_timer = DAMAGE_COOLDOWN
        event_bus.publish(Event("player_hurt", {"damage": CONTACT_DAMAGE}))


def check_attack_hit(enemy: Actor, attack_event: Event, event_bus: EventBus):
    """Check if the player's attack hit this enemy.

    In OpenClaw, attack hitboxes are temporary physics bodies (sensors)
    that overlap-test against enemy collision shapes.
    """
    e_pos = enemy.get_component(PositionComponent)
    e_phys = enemy.get_component(PhysicsComponent)
    health = enemy.get_component(HealthComponent)

    if not health or not health.alive:
        return

    ax = attack_event.data["x"]
    ay = attack_event.data["y"]
    aw = attack_event.data["width"]
    ah = attack_event.data["height"]

    if aabb_overlap(ax, ay, aw, ah,
                    e_pos.x, e_pos.y, e_phys.width, e_phys.height):
        health.take_damage(attack_event.data["damage"])
        if not health.alive:
            enemy.active = False
            event_bus.publish(Event("enemy_killed", {
                "x": e_pos.x, "y": e_pos.y
            }))
