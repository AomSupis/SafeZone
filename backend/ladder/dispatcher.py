"""One background thread that sends queued ladder deliveries, so no API request waits on a notifier.

POST /locations and the incident routes only call kick(). The thread runs service.dispatch_pending(), which talks
to the notifiers outside the DB lock. One thread per process: run uvicorn with a single worker (the default),
or several processes would each send the same pending deliveries.
"""
import threading
import traceback
from collections.abc import Callable


class Dispatcher:
    def __init__(self, run: Callable[[], int]) -> None:
        self._run = run
        self._cond = threading.Condition()
        self._requested = False
        self._busy = False
        self._thread: threading.Thread | None = None

    def kick(self) -> None:
        """Ask for a dispatch pass. Returns at once; starts the worker thread on first use."""
        with self._cond:
            self._requested = True
            if self._thread is None:
                self._thread = threading.Thread(target=self._loop, name='ladder-dispatch', daemon=True)
                self._thread.start()
            self._cond.notify_all()

    def drain(self, timeout: float = 5.0) -> bool:
        """Wait until every requested pass has finished. For tests and scripts. False on timeout."""
        with self._cond:
            return self._cond.wait_for(lambda: not self._requested and not self._busy, timeout)

    def _loop(self) -> None:
        while True:
            with self._cond:
                self._cond.wait_for(lambda: self._requested)
                self._requested, self._busy = False, True
            try:
                self._run()
            except Exception:  # noqa: BLE001 - keep the worker alive; deliveries stay pending for the next pass
                traceback.print_exc()
            finally:
                with self._cond:
                    self._busy = False
                    self._cond.notify_all()
