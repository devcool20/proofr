import threading
import time
from collections import deque

from fastapi import HTTPException


class GenerationQuota:
    """Bounded, per-session local-process limit; production distributed limits come later."""

    def __init__(self, limit):
        self.limit = limit
        self.entries = {}
        self.lock = threading.Lock()

    def take(self, owner):
        now = time.monotonic()
        with self.lock:
            if len(self.entries) >= 5000:
                self.entries = {k: q for k, q in self.entries.items() if q and q[-1] > now - 3600}
                if owner not in self.entries and len(self.entries) >= 5000:
                    raise HTTPException(503, "Generation session capacity reached")
            queue = self.entries.setdefault(owner, deque())
            while queue and queue[0] <= now - 3600:
                queue.popleft()
            if len(queue) >= self.limit:
                raise HTTPException(
                    429, "Generation request limit reached; try again after an hour"
                )
            queue.append(now)
