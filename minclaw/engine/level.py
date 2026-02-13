"""
Level Loader - Maps to OpenClaw's level loading from CLAW.REZ assets.

In OpenClaw, levels are loaded from the original game's resource archive:
  - CLAW.REZ contains level data in a custom binary format (WAP/WWD)
  - libwap parses these files to extract tile maps, object placements,
    parallax layers, and other level metadata
  - Each level has: tile data, object spawn points, camera bounds,
    background music reference, and parallax layer definitions
  - Level data is converted to the engine's internal representation
    using TinyXML for additional configuration

The level format in Captain Claw (WWD - Wap World Document):
  - Tile layers (background, action, foreground)
  - Object placement (enemies, pickups, checkpoints, hazards)
  - Tile properties (solid, death, climb, etc.)

MinClaw uses a simple text-based format where each character represents
a tile or object. This captures the data-driven design philosophy
without needing the original game assets.

Level file format:
  '#' = Solid wall/ground tile
  '.' = Empty space (air)
  'P' = Player spawn point
  'E' = Enemy spawn point
  'T' = Treasure pickup
  'H' = Health pickup
  'G' = Goal/exit point
  '-' = Platform (thin, can be jumped through... simplified to solid)
"""

from engine.actor import (
    Actor, PositionComponent, PhysicsComponent, RenderComponent
)

# Tile size in pixels (OpenClaw uses 64x64 tiles)
TILE_SIZE = 32

# Tile type colors (replacing OpenClaw's sprite-based tiles)
TILE_COLORS = {
    "#": (80, 70, 60),    # Brown stone wall
    "-": (100, 90, 75),   # Lighter platform
}


class LevelData:
    """Parsed level information.

    In OpenClaw, this would be the WWD (Wap World Document) parsed by libwap,
    containing tile grids, object spawn points, and level metadata.
    """

    def __init__(self):
        self.width = 0          # Level width in tiles
        self.height = 0         # Level height in tiles
        self.pixel_width = 0    # Level width in pixels
        self.pixel_height = 0   # Level height in pixels
        self.tiles: list[Actor] = []       # Static tile actors
        self.player_spawn = (0, 0)         # Player start position
        self.enemy_spawns: list[tuple] = []  # Enemy positions
        self.treasure_spawns: list[tuple] = []  # Treasure positions
        self.health_spawns: list[tuple] = []  # Health pickup positions
        self.goal_pos = (0, 0)             # Level exit position


def load_level(filepath: str) -> LevelData:
    """Load a level from a text file.

    OpenClaw equivalent: LevelLoader + libwap parsing of CLAW.REZ levels.

    In OpenClaw, the level loading pipeline is:
      1. libwap reads the WWD binary format from CLAW.REZ
      2. Tile data is converted to a renderable tile map
      3. Object data creates actor spawn definitions
      4. Level properties set camera bounds, music, etc.

    Our simplified pipeline:
      1. Read text file
      2. Parse each character as a tile or spawn point
      3. Create Actor objects for solid tiles
      4. Record spawn points for dynamic actors
    """
    level = LevelData()

    with open(filepath, "r") as f:
        lines = f.readlines()

    # Strip trailing whitespace but preserve structure
    rows = [line.rstrip("\n") for line in lines if line.strip()]

    level.height = len(rows)
    level.width = max(len(row) for row in rows) if rows else 0
    level.pixel_width = level.width * TILE_SIZE
    level.pixel_height = level.height * TILE_SIZE

    for row_idx, row in enumerate(rows):
        for col_idx, char in enumerate(row):
            world_x = col_idx * TILE_SIZE
            world_y = row_idx * TILE_SIZE

            if char in ("#", "-"):
                # Create a static tile actor
                # (In OpenClaw, tiles are part of the tile map layer,
                # not individual actors. But for simplicity, we make
                # each solid tile an actor with a static physics body.)
                tile = Actor(f"Tile_{row_idx}_{col_idx}")
                tile.tag = "tile"
                tile.add_component(PositionComponent(world_x, world_y))
                tile.add_component(PhysicsComponent(
                    TILE_SIZE, TILE_SIZE,
                    has_gravity=False,
                    is_static=True
                ))
                color = TILE_COLORS.get(char, (128, 128, 128))
                tile.add_component(RenderComponent(TILE_SIZE, TILE_SIZE, color))
                level.tiles.append(tile)

            elif char == "P":
                level.player_spawn = (world_x, world_y)

            elif char == "E":
                level.enemy_spawns.append((world_x, world_y))

            elif char == "T":
                level.treasure_spawns.append((world_x, world_y))

            elif char == "H":
                level.health_spawns.append((world_x, world_y))

            elif char == "G":
                level.goal_pos = (world_x, world_y)

    return level
