"""Demo clock. Off by default; set SAFEZONE_DEMO=1 to let the demo console speed time up.

Every 'now' in the API goes through clock.now(), so outing windows, check-in grace periods,
companion taps and alert acknowledgements all run on the same (possibly accelerated) time.
"""
import os
import time
from datetime import datetime, timezone
from threading import Lock

MAX_SPEED = 600.0


class DemoClock:
    def __init__(self):
        self.enabled = os.environ.get('SAFEZONE_DEMO') == '1'
        self._lock = Lock()
        self.reset()

    def reset(self):
        with self._lock:
            self._real = time.time()
            self._virtual = self._real
            self.speed = 1.0
            self.last_speed = 1.0  # last speed above 0: a pause keeps the lost-signal yardstick it had while running

    def _virtual_now(self):
        return self._virtual + (time.time() - self._real) * self.speed

    def now(self):
        if not self.enabled:
            return datetime.now(timezone.utc)
        with self._lock:
            return datetime.fromtimestamp(self._virtual_now(), timezone.utc)

    def set(self, speed=None, to=None):
        """Change speed and/or jump to a moment. Time keeps flowing from the new anchor."""
        with self._lock:
            current = self._virtual_now()
            self._real = time.time()
            self._virtual = to.timestamp() if to is not None else current
            if speed is not None:
                self.speed = float(speed)
                if self.speed > 0:
                    self.last_speed = self.speed

    def gap_speed(self):
        """Speed for lost-signal limits: 1 outside demo mode, the last running speed while paused."""
        if not self.enabled:
            return 1.0
        return self.speed if self.speed > 0 else self.last_speed

    def snapshot(self):
        moment = self.now()
        return {'enabled': self.enabled, 'now': moment.isoformat(timespec='milliseconds'),
                'speed': self.speed if self.enabled else 1.0, 'last_speed': self.gap_speed()}


clock = DemoClock()
