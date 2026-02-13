"""
MinClaw Engine - A minimal reimplementation of the OpenClaw game engine.

OpenClaw is a C++ reimplementation of Captain Claw (1997) that uses:
  - SDL2 for rendering, input, audio
  - Box2D for physics
  - TinyXML for data-driven configuration

MinClaw recreates these core systems in Python + pygame for educational purposes.
Each module maps to a corresponding OpenClaw subsystem:

  engine/events.py   -> OpenClaw/ClawEvents (event bus for decoupled communication)
  engine/actor.py    -> OpenClaw/ActorController (entity-component architecture)
  engine/physics.py  -> Box2D integration (gravity, AABB collision detection)
  engine/renderer.py -> OpenClaw/ClawHumanView (camera, sprite rendering)
  engine/level.py    -> libwap / level loading (data-driven level design)
  engine/app.py      -> OpenClaw/ClawGameApp (game loop, state management)
"""
