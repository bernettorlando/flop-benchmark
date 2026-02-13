"""
Game Application - Maps to OpenClaw's ClawGameApp.cpp/.h

In OpenClaw, ClawGameApp is the top-level application class that:
  - Initializes SDL2 (video, audio, input)
  - Creates the game logic (ClawGameLogic)
  - Creates the human view (ClawHumanView)
  - Runs the main game loop
  - Manages game states (menu, playing, paused, game over)

The OpenClaw game loop follows a classic pattern:
  1. Process SDL events (input, window events)
  2. Update game logic (physics, AI, game rules)
  3. Render the scene (through the human view)
  4. Cap frame rate

The relationship between classes:
  ClawGameApp
    ├── ClawGameLogic (game rules, actor management)
    │     ├── PhysicsWorld (Box2D simulation)
    │     ├── ActorFactory (creates actors from definitions)
    │     └── Actor list (all game entities)
    └── ClawHumanView (rendering, camera, input -> commands)
          ├── Camera
          ├── HUD
          └── SDL Renderer

MinClaw combines the GameApp and GameLogic roles into one class
for simplicity, while preserving the overall flow.
"""

import sys
import os
import pygame

from engine.events import EventBus, Event
from engine.physics import PhysicsWorld
from engine.renderer import Camera, Renderer
from engine.level import load_level, TILE_SIZE
from engine.actor import PositionComponent, PhysicsComponent, HealthComponent

from actors.player import create_player, PlayerController
from actors.enemy import (
    create_enemy, check_enemy_player_contact, check_attack_hit
)
from actors.pickup import (
    create_treasure, create_health_pickup, create_goal,
    check_player_pickup
)


# Window settings
SCREEN_WIDTH = 800
SCREEN_HEIGHT = 600
FPS = 60
WINDOW_TITLE = "MinClaw - Minimal OpenClaw"


class GameState:
    """Game state enumeration.

    OpenClaw equivalent: BaseGameState with states like:
      BGS_MainMenu, BGS_Loading, BGS_Playing, BGS_Paused, etc.
    """
    PLAYING = "playing"
    GAME_OVER = "game_over"
    LEVEL_COMPLETE = "level_complete"


class GameApp:
    """Main game application.

    OpenClaw equivalent: ClawGameApp + ClawGameLogic

    This is the heart of the engine. It owns:
      - The event bus (communication backbone)
      - The physics world (collision detection)
      - The renderer (visual output)
      - All actors (entities in the game world)
      - The game state machine
    """

    def __init__(self, level_path: str):
        # --- Initialize pygame (OpenClaw: SDL_Init) ---
        pygame.init()
        self.screen = pygame.display.set_mode((SCREEN_WIDTH, SCREEN_HEIGHT))
        pygame.display.set_caption(WINDOW_TITLE)
        self.clock = pygame.time.Clock()

        # --- Core systems ---
        self.event_bus = EventBus()
        self.physics = PhysicsWorld()
        self.camera = Camera(SCREEN_WIDTH, SCREEN_HEIGHT)
        self.renderer = Renderer(self.screen, self.camera)

        # --- Game state ---
        self.state = GameState.PLAYING
        self.running = True

        # --- Actor storage ---
        # (OpenClaw: ClawGameLogic maintains actor maps by ID and type)
        self.all_actors = []
        self.enemies = []
        self.pickups = []
        self.player = None
        self.player_ctrl = None

        # --- Subscribe to events ---
        self.event_bus.subscribe("player_died", self._on_player_died)
        self.event_bus.subscribe("level_complete", self._on_level_complete)
        self.event_bus.subscribe("player_attack", self._on_player_attack)

        # --- Load level ---
        self._load_level(level_path)

    def _load_level(self, level_path: str):
        """Load a level and spawn all actors.

        OpenClaw equivalent: ClawGameLogic::VLoadGame
        In OpenClaw, this reads the level WWD data, creates the tile map,
        and spawns actors at their defined positions.
        """
        level = load_level(level_path)

        # Set camera bounds to level size
        self.camera.level_width = level.pixel_width
        self.camera.level_height = level.pixel_height

        # Add tile actors (static geometry)
        for tile in level.tiles:
            self.all_actors.append(tile)
            self.physics.add_actor(tile)

        # Spawn player
        px, py = level.player_spawn
        self.player = create_player(px, py, self.event_bus)
        self.player_ctrl = PlayerController(self.player, self.event_bus)
        self.all_actors.append(self.player)
        self.physics.add_actor(self.player)

        # Spawn enemies
        for (ex, ey) in level.enemy_spawns:
            enemy = create_enemy(ex, ey, self.event_bus)
            self.enemies.append(enemy)
            self.all_actors.append(enemy)
            self.physics.add_actor(enemy)

        # Spawn treasures
        for (tx, ty) in level.treasure_spawns:
            treasure = create_treasure(tx, ty)
            self.pickups.append(treasure)
            self.all_actors.append(treasure)

        # Spawn health pickups
        for (hx, hy) in level.health_spawns:
            health = create_health_pickup(hx, hy)
            self.pickups.append(health)
            self.all_actors.append(health)

        # Spawn goal
        gx, gy = level.goal_pos
        if gx > 0 or gy > 0:
            goal = create_goal(gx, gy)
            self.pickups.append(goal)
            self.all_actors.append(goal)

    def run(self):
        """Main game loop.

        OpenClaw equivalent: ClawGameApp::MainLoop

        The classic game loop pattern used by OpenClaw and most game engines:
          while running:
            process_input()    # Handle SDL events
            update(dt)         # Update game state
            render()           # Draw everything
            cap_framerate()    # Wait for next frame

        Delta time (dt) ensures consistent game speed regardless of
        frame rate. OpenClaw also uses this approach.
        """
        while self.running:
            # Delta time in seconds (OpenClaw: tracks time with SDL_GetTicks)
            dt = self.clock.tick(FPS) / 1000.0
            # Clamp dt to prevent physics explosions on lag spikes
            dt = min(dt, 1.0 / 30.0)

            self._process_events()
            self._update(dt)
            self._render()

        pygame.quit()

    def _process_events(self):
        """Handle pygame/SDL events.

        OpenClaw equivalent: ClawHumanView::VOnMsgProc
        Processes window events (close, resize) and input events.
        Game input (movement, attack) is handled by PlayerController.
        """
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                self.running = False
            elif event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    self.running = False
                elif event.key == pygame.K_r:
                    # Restart (not in original OpenClaw, but useful for testing)
                    if self.state != GameState.PLAYING:
                        self._restart()

    def _update(self, dt: float):
        """Update all game systems.

        OpenClaw equivalent: ClawGameLogic::VOnUpdate

        Update order matters! In OpenClaw:
          1. Process queued events
          2. Update game logic (AI, player input)
          3. Step physics (Box2D)
          4. Handle collision results
          5. Clean up dead actors
        """
        if self.state != GameState.PLAYING:
            return

        # 1. Process deferred events from last frame
        self.event_bus.process_queue()

        # 2. Update player controller (input + state machine)
        self.player_ctrl.update(dt)

        # 3. Update all actors (AI, etc.)
        for actor in self.all_actors:
            if actor.active:
                actor.update(dt)

        # 4. Physics step (gravity, movement, collision detection)
        collisions = self.physics.step(dt)

        # 5. Game logic: check pickups
        for pickup in self.pickups:
            if pickup.active:
                check_player_pickup(self.player, pickup, self.event_bus)

        # 6. Game logic: check enemy-player contact damage
        for enemy in self.enemies:
            if enemy.active:
                check_enemy_player_contact(enemy, self.player, self.event_bus)

        # 7. Clean up dead actors
        # (OpenClaw: actors marked for destruction are removed after update)
        self._cleanup_actors()

        # 8. Update camera to follow player
        pos = self.player.get_component(PositionComponent)
        self.camera.follow(pos.x, pos.y)

    def _render(self):
        """Render the current frame.

        OpenClaw equivalent: ClawHumanView::VOnRender

        Render order (back to front):
          1. Clear screen (OpenClaw: render background/parallax layers)
          2. Render tiles (OpenClaw: render tile map layers)
          3. Render actors (OpenClaw: render sorted by z-order)
          4. Render HUD overlay
          5. Flip display (present to screen)
        """
        self.renderer.clear()

        # Render all active actors
        for actor in self.all_actors:
            if actor.active:
                self.renderer.render_actor(actor)

        # Render HUD
        health_comp = self.player.get_component(HealthComponent)
        self.renderer.render_hud(
            health=health_comp.health,
            max_health=health_comp.max_health,
            score=self.player_ctrl.score,
            lives=self.player_ctrl.lives
        )

        # Render state messages
        if self.state == GameState.GAME_OVER:
            self.renderer.render_message("GAME OVER", -20)
            self.renderer.render_message("Press R to restart", 20)
        elif self.state == GameState.LEVEL_COMPLETE:
            self.renderer.render_message("LEVEL COMPLETE!", -20)
            self.renderer.render_message(
                f"Score: {self.player_ctrl.score}", 20)

        pygame.display.flip()

    def _cleanup_actors(self):
        """Remove inactive actors from all lists.

        OpenClaw equivalent: Deferred actor destruction after update loop.
        Actors flagged for destruction during the update are removed here
        to avoid modifying lists during iteration.
        """
        self.all_actors = [a for a in self.all_actors if a.active]
        self.enemies = [e for e in self.enemies if e.active]
        self.pickups = [p for p in self.pickups if p.active]

        # Also clean up physics world
        for actor in list(self.physics.actors):
            if not actor.active:
                self.physics.remove_actor(actor)

    def _on_player_died(self, event: Event):
        """Handle player death.

        OpenClaw: Triggers death animation, decrements lives,
        respawns at last checkpoint or game over.
        """
        self.player_ctrl.lives -= 1
        if self.player_ctrl.lives <= 0:
            self.state = GameState.GAME_OVER

    def _on_level_complete(self, event: Event):
        """Handle level completion.

        OpenClaw: Triggers level complete sequence, tallies score,
        transitions to next level.
        """
        self.state = GameState.LEVEL_COMPLETE

    def _on_player_attack(self, event: Event):
        """Route player attack to all enemies for hit detection.

        OpenClaw: This would be handled by Box2D sensor callbacks
        on the attack hitbox actor.
        """
        for enemy in self.enemies:
            if enemy.active:
                check_attack_hit(enemy, event, self.event_bus)

    def _restart(self):
        """Restart the game (not part of original OpenClaw architecture).

        In OpenClaw, restarting involves reloading the level through
        the game state manager. We take a shortcut and just exit,
        letting the user re-run the program.
        """
        self.running = False
