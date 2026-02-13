#!/usr/bin/env python3
"""
MinClaw - A Minimal OpenClaw Implementation
============================================

This is a simplified, educational reimplementation of OpenClaw, which itself
is an open-source C++ reimplementation of Captain Claw (1997) by Monolith.

Purpose:
  Demonstrate the core architecture and systems of a 2D platformer engine
  in ~800 lines of Python, mapping each component to its OpenClaw equivalent.

Architecture Overview:
  OpenClaw (C++)              MinClaw (Python)
  ─────────────               ────────────────
  ClawGameApp                 engine/app.py       (game loop, initialization)
  ClawGameLogic               engine/app.py       (game rules, actor management)
  ClawHumanView               engine/renderer.py  (camera, drawing, HUD)
  ClawEvents / EventMgr       engine/events.py    (pub/sub event system)
  Actor / ActorController     engine/actor.py     (entity-component pattern)
  ClawPhysics / Box2D         engine/physics.py   (gravity, AABB collision)
  Level loading / libwap      engine/level.py     (text-based level format)

Controls:
  Arrow keys / WASD  - Move left/right
  Space / W / Up     - Jump
  Z / J              - Attack
  ESC                - Quit
  R                  - Restart (after game over)

Requirements:
  pip install pygame

Run:
  python main.py
  python main.py levels/level1.txt    # Load a specific level

Project: https://github.com/pjasicek/OpenClaw (original OpenClaw)
"""

import sys
import os

# Ensure imports work from the minclaw directory
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from engine.app import GameApp


def main():
    # Default level path
    level_path = os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "levels", "level1.txt"
    )

    # Allow specifying a level file as command-line argument
    if len(sys.argv) > 1:
        level_path = sys.argv[1]

    if not os.path.exists(level_path):
        print(f"Error: Level file not found: {level_path}")
        print("Usage: python main.py [level_file.txt]")
        sys.exit(1)

    print("MinClaw - Minimal OpenClaw")
    print("=" * 30)
    print("Controls:")
    print("  Arrow keys / WASD  - Move")
    print("  Space / W / Up     - Jump")
    print("  Z / J              - Attack")
    print("  ESC                - Quit")
    print()

    game = GameApp(level_path)
    game.run()


if __name__ == "__main__":
    main()
