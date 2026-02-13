"""
Event System - Maps to OpenClaw's ClawEvents.cpp/.h

In OpenClaw, the event system uses a publish/subscribe pattern to decouple
game systems. For example, when the player picks up treasure, an event is
fired that the HUD listens to for updating the score display.

OpenClaw uses an EventMgr class with event types like:
  - EventData_Actor_Attack
  - EventData_Pickup_Item
  - EventData_Destroy_Actor
  - EventData_New_Life

MinClaw simplifies this to a lightweight EventBus with string-based event names.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Callable


@dataclass
class Event:
    """A game event carrying a type name and arbitrary data.

    In OpenClaw, events are C++ classes inheriting from BaseEventData.
    Here we use a simple dataclass with a dict payload.
    """
    name: str
    data: dict = field(default_factory=dict)


class EventBus:
    """Publish/subscribe event bus for decoupled communication.

    OpenClaw equivalent: EventMgr (manages event listeners and dispatch).

    Usage:
        bus = EventBus()
        bus.subscribe("pickup_treasure", my_handler)
        bus.publish(Event("pickup_treasure", {"value": 100}))

    This pattern lets systems communicate without direct references:
    - Physics detects a collision -> publishes "actor_collision"
    - Game logic subscribes -> decides what happens (damage, pickup, etc.)
    - HUD subscribes to "score_changed" -> updates display
    """

    def __init__(self):
        # Map of event_name -> list of callback functions
        self._listeners: dict[str, list[Callable]] = defaultdict(list)
        # Queue for events to be processed next frame (deferred dispatch)
        self._queue: list[Event] = []

    def subscribe(self, event_name: str, callback: Callable):
        """Register a callback for a specific event type.

        In OpenClaw, this is analogous to registering an event delegate
        with the EventMgr for a specific EventType.
        """
        self._listeners[event_name].append(callback)

    def unsubscribe(self, event_name: str, callback: Callable):
        """Remove a callback. Important for cleanup when actors are destroyed."""
        if event_name in self._listeners:
            self._listeners[event_name] = [
                cb for cb in self._listeners[event_name] if cb != callback
            ]

    def publish(self, event: Event):
        """Immediately dispatch an event to all subscribers.

        In OpenClaw, some events are immediate (trigger) and some are
        queued (queue). Here we support both patterns.
        """
        for callback in self._listeners.get(event.name, []):
            callback(event)

    def queue(self, event: Event):
        """Queue an event for deferred processing.

        Useful when you don't want to trigger side effects in the middle
        of a physics step or update loop.
        """
        self._queue.append(event)

    def process_queue(self):
        """Process all queued events. Called once per frame in the game loop."""
        events = self._queue[:]
        self._queue.clear()
        for event in events:
            self.publish(event)
