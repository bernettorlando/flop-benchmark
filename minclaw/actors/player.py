"""
Player Actor - Maps to Captain Claw in OpenClaw.

In OpenClaw, Captain Claw is the player-controlled character with:
  - Multiple animation states (idle, walk, jump, fall, attack, climb, etc.)
  - Physics body with specific collision filtering
  - Health/lives system
  - Weapons: pistol, magic claw, dynamite
  - Powerups: catnip (invincibility), ghost (invisibility)

The player controller in OpenClaw handles:
  - Input processing (keyboard/gamepad)
  - State machine for animations
  - Attack logic with hitboxes
  - Interaction with ladders, ropes, and spring boards
  - Death and respawn logic

MinClaw captures the essential platformer mechanics: move, jump, attack.
"""

import pygame
from engine.actor import (
    Actor, PositionComponent, PhysicsComponent,
    RenderComponent, HealthComponent
)
from engine.events import EventBus, Event


# Player constants
PLAYER_WIDTH = 24
PLAYER_HEIGHT = 40
PLAYER_SPEED = 200.0    # Pixels/sec horizontal
JUMP_VELOCITY = -420.0  # Negative = upward
ATTACK_RANGE = 40       # Pixels
ATTACK_DAMAGE = 25
ATTACK_COOLDOWN = 0.3   # Seconds between attacks


class PlayerState:
    """Player state machine.

    OpenClaw equivalent: ClawControllableComponent's state machine
    In OpenClaw, the player has states like:
      ClawState_Standing, ClawState_Walking, ClawState_Jumping,
      ClawState_Falling, ClawState_Attacking, ClawState_Dying, etc.

    Each state determines which animation plays and what inputs are accepted.
    """
    IDLE = "idle"
    WALKING = "walking"
    JUMPING = "jumping"
    FALLING = "falling"
    ATTACKING = "attacking"
    DEAD = "dead"


# Visual colors for each state (replacing sprite animations)
STATE_COLORS = {
    PlayerState.IDLE:      (30, 120, 255),   # Blue
    PlayerState.WALKING:   (30, 150, 255),   # Light blue
    PlayerState.JUMPING:   (80, 180, 255),   # Sky blue
    PlayerState.FALLING:   (80, 180, 255),
    PlayerState.ATTACKING: (255, 180, 30),   # Orange (attacking)
    PlayerState.DEAD:      (100, 100, 100),  # Gray
}


def create_player(x: float, y: float, event_bus: EventBus) -> Actor:
    """Factory function to create the player actor.

    OpenClaw equivalent: ActorFactory creating the Claw actor from XML.
    In OpenClaw, actors are defined in XML files that list which
    components to attach and their initial properties.
    """
    player = Actor("Captain Claw")
    player.tag = "player"

    player.add_component(PositionComponent(x, y))
    player.add_component(PhysicsComponent(
        PLAYER_WIDTH, PLAYER_HEIGHT,
        has_gravity=True,
        is_static=False
    ))
    player.add_component(RenderComponent(
        PLAYER_WIDTH, PLAYER_HEIGHT,
        STATE_COLORS[PlayerState.IDLE]
    ))
    player.add_component(HealthComponent(100))

    return player


class PlayerController:
    """Handles player input and state logic.

    OpenClaw equivalent: ClawControllableComponent + input handling
    in ClawHumanView.

    In OpenClaw, input goes through SDL2 -> HumanView -> GameLogic.
    The ClawControllableComponent processes movement commands and
    manages the player's state machine.
    """

    def __init__(self, player: Actor, event_bus: EventBus):
        self.player = player
        self.event_bus = event_bus
        self.state = PlayerState.IDLE
        self.attack_timer = 0.0
        self.score = 0
        self.lives = 3

        # Subscribe to game events
        event_bus.subscribe("pickup_treasure", self._on_treasure)
        event_bus.subscribe("pickup_health", self._on_health)
        event_bus.subscribe("player_hurt", self._on_hurt)

    def update(self, dt: float):
        """Process input and update player state each frame."""
        if self.state == PlayerState.DEAD:
            return

        phys = self.player.get_component(PhysicsComponent)
        pos = self.player.get_component(PositionComponent)
        render = self.player.get_component(RenderComponent)
        health = self.player.get_component(HealthComponent)

        if not health.alive:
            self.state = PlayerState.DEAD
            render.color = STATE_COLORS[PlayerState.DEAD]
            self.event_bus.publish(Event("player_died"))
            return

        # Tick attack cooldown
        if self.attack_timer > 0:
            self.attack_timer -= dt

        # --- Input handling ---
        # (OpenClaw: SDL_PollEvent -> HumanView::VOnKeyDown -> command queue)
        keys = pygame.key.get_pressed()

        # Horizontal movement
        phys.vel_x = 0
        if keys[pygame.K_LEFT] or keys[pygame.K_a]:
            phys.vel_x = -PLAYER_SPEED
            pos.facing_right = False
        if keys[pygame.K_RIGHT] or keys[pygame.K_d]:
            phys.vel_x = PLAYER_SPEED
            pos.facing_right = True

        # Jump (only when grounded - OpenClaw also checks grounded state)
        if (keys[pygame.K_SPACE] or keys[pygame.K_w] or keys[pygame.K_UP]):
            if phys.on_ground:
                phys.vel_y = JUMP_VELOCITY
                phys.on_ground = False

        # Attack
        if keys[pygame.K_z] or keys[pygame.K_j]:
            if self.attack_timer <= 0:
                self._attack()
                self.attack_timer = ATTACK_COOLDOWN

        # --- State machine update ---
        # (OpenClaw: ClawControllableComponent determines animation state)
        if self.attack_timer > ATTACK_COOLDOWN * 0.5:
            self.state = PlayerState.ATTACKING
        elif not phys.on_ground:
            self.state = PlayerState.JUMPING if phys.vel_y < 0 else PlayerState.FALLING
        elif phys.vel_x != 0:
            self.state = PlayerState.WALKING
        else:
            self.state = PlayerState.IDLE

        # Update visual based on state
        render.color = STATE_COLORS.get(self.state, STATE_COLORS[PlayerState.IDLE])

    def _attack(self):
        """Fire an attack event.

        OpenClaw equivalent: Creating an attack hitbox / firing projectile.
        In OpenClaw, Captain Claw can:
          - Swing his sword (melee)
          - Shoot his pistol (projectile)
          - Throw dynamite (arc projectile)
          - Use magic claw (powerful ranged)

        MinClaw simplifies to a melee attack that publishes an event
        for the game logic to check against nearby enemies.
        """
        pos = self.player.get_component(PositionComponent)
        attack_x = pos.x + (ATTACK_RANGE if pos.facing_right else -ATTACK_RANGE)

        self.event_bus.publish(Event("player_attack", {
            "x": attack_x,
            "y": pos.y,
            "width": ATTACK_RANGE,
            "height": PLAYER_HEIGHT,
            "damage": ATTACK_DAMAGE,
            "facing_right": pos.facing_right,
        }))

    def _on_treasure(self, event: Event):
        """Handle treasure pickup - increase score."""
        self.score += event.data.get("value", 100)
        self.event_bus.publish(Event("score_changed", {"score": self.score}))

    def _on_health(self, event: Event):
        """Handle health pickup - restore health."""
        health = self.player.get_component(HealthComponent)
        heal_amount = event.data.get("amount", 25)
        health.health = min(health.max_health, health.health + heal_amount)

    def _on_hurt(self, event: Event):
        """Handle taking damage."""
        health = self.player.get_component(HealthComponent)
        health.take_damage(event.data.get("damage", 10))
