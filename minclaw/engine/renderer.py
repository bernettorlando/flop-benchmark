"""
Renderer - Maps to OpenClaw's ClawHumanView and rendering pipeline.

In OpenClaw, rendering is handled by:
  - ClawHumanView: The "view" in an MVC-like pattern, manages the camera
    and processes the scene for display
  - SDL2 + SDL_Image: Low-level rendering of sprites, tiles, backgrounds
  - ActorRenderComponent: Each actor's visual representation
  - Parallax scrolling: Multiple background layers at different speeds

The rendering pipeline in OpenClaw:
  1. Update camera position (follows player with some smoothing)
  2. Render background layers (parallax)
  3. Render tile map (the level geometry)
  4. Render actors (sorted by z-order)
  5. Render HUD overlay (health, score, lives)

MinClaw simplifies this to colored rectangles with a camera system.
"""

import pygame
from engine.actor import Actor, PositionComponent, RenderComponent


# Colors for the HUD and background
COLOR_BG = (40, 44, 52)       # Dark background
COLOR_HUD_BG = (20, 22, 26)   # HUD bar background
COLOR_HUD_TEXT = (200, 200, 200)
COLOR_HEALTH = (220, 50, 50)
COLOR_HEALTH_BG = (80, 20, 20)


class Camera:
    """Scrolling camera that follows the player.

    OpenClaw equivalent: Part of ClawHumanView
    In OpenClaw, the camera follows Captain Claw with configurable
    bounds and smoothing. The camera defines what portion of the
    level is visible on screen.
    """

    def __init__(self, screen_width: int, screen_height: int):
        self.x = 0.0
        self.y = 0.0
        self.screen_width = screen_width
        self.screen_height = screen_height
        # Level bounds (set when level loads)
        self.level_width = 0
        self.level_height = 0

    def follow(self, target_x: float, target_y: float):
        """Center camera on a target position (usually the player).

        In OpenClaw, the camera has a "dead zone" where small player
        movements don't scroll. We simplify to direct centering.
        """
        self.x = target_x - self.screen_width // 2
        self.y = target_y - self.screen_height // 2

        # Clamp to level bounds (don't show outside the level)
        if self.level_width > 0:
            self.x = max(0, min(self.x, self.level_width - self.screen_width))
        if self.level_height > 0:
            self.y = max(0, min(self.y, self.level_height - self.screen_height))

    def world_to_screen(self, world_x: float, world_y: float) -> tuple[int, int]:
        """Convert world coordinates to screen coordinates.

        Every object in the game has a world position. The camera
        transforms this to where it should appear on screen.
        """
        return (int(world_x - self.x), int(world_y - self.y))


class Renderer:
    """Handles all drawing operations.

    OpenClaw equivalent: The rendering parts of ClawHumanView + SDL2 backend.

    In OpenClaw, sprites are loaded from the CLAW.REZ archive (a custom
    resource format). Each sprite frame has pixel data, palette info,
    and offset data. The renderer blits these to the SDL surface.

    MinClaw draws colored rectangles instead of sprites, but the camera
    and layering concepts are the same.
    """

    def __init__(self, screen: pygame.Surface, camera: Camera):
        self.screen = screen
        self.camera = camera
        self.font = None
        self._init_font()

    def _init_font(self):
        """Initialize font for HUD text."""
        pygame.font.init()
        self.font = pygame.font.SysFont("monospace", 18)

    def clear(self):
        """Clear the screen. Called at the start of each frame."""
        self.screen.fill(COLOR_BG)

    def render_actor(self, actor: Actor):
        """Render a single actor using its RenderComponent.

        In OpenClaw, this would:
          1. Get the actor's current animation frame
          2. Apply the sprite's offset
          3. Transform world position to screen position via camera
          4. Blit the sprite to the screen with proper z-ordering
        """
        render_comp = actor.get_component(RenderComponent)
        pos_comp = actor.get_component(PositionComponent)
        if not render_comp or not pos_comp or not render_comp.visible:
            return

        screen_x, screen_y = self.camera.world_to_screen(pos_comp.x, pos_comp.y)

        # Frustum culling: skip actors outside the visible area
        # (OpenClaw does this too - no point rendering off-screen objects)
        if (screen_x + render_comp.width < 0 or screen_x > self.camera.screen_width or
                screen_y + render_comp.height < 0 or screen_y > self.camera.screen_height):
            return

        pygame.draw.rect(self.screen, render_comp.color,
                         (screen_x, screen_y, render_comp.width, render_comp.height))

        # Draw a simple border for visibility
        pygame.draw.rect(self.screen, (0, 0, 0),
                         (screen_x, screen_y, render_comp.width, render_comp.height), 1)

    def render_hud(self, health: int, max_health: int, score: int, lives: int):
        """Render the heads-up display.

        OpenClaw equivalent: HUD rendering in ClawHumanView
        The original game shows: health bar, lives count, score,
        pistol/magic/dynamite ammo, and collected treasure pieces.
        """
        hud_height = 36
        hud_rect = pygame.Rect(0, 0, self.camera.screen_width, hud_height)
        pygame.draw.rect(self.screen, COLOR_HUD_BG, hud_rect)

        # Health bar
        bar_x, bar_y = 10, 8
        bar_width, bar_height = 120, 20
        pygame.draw.rect(self.screen, COLOR_HEALTH_BG,
                         (bar_x, bar_y, bar_width, bar_height))
        health_width = int(bar_width * health / max(max_health, 1))
        pygame.draw.rect(self.screen, COLOR_HEALTH,
                         (bar_x, bar_y, health_width, bar_height))
        hp_text = self.font.render(f"HP {health}/{max_health}", True, COLOR_HUD_TEXT)
        self.screen.blit(hp_text, (bar_x + bar_width + 8, bar_y))

        # Score
        score_text = self.font.render(f"Score: {score}", True, COLOR_HUD_TEXT)
        self.screen.blit(score_text, (320, bar_y))

        # Lives
        lives_text = self.font.render(f"Lives: {lives}", True, COLOR_HUD_TEXT)
        self.screen.blit(lives_text, (520, bar_y))

    def render_message(self, text: str, y_offset: int = 0):
        """Render centered text on screen (for game over, level complete, etc.)."""
        if not self.font:
            return
        surface = self.font.render(text, True, (255, 255, 200))
        x = (self.camera.screen_width - surface.get_width()) // 2
        y = (self.camera.screen_height - surface.get_height()) // 2 + y_offset
        self.screen.blit(surface, (x, y))
