"""Deterministic live sample heart rate for the Health tab."""

import hashlib
import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Final, Literal

if __package__:
    from .geofencing import distance_m
    from .health_sample import LABEL, THRESHOLDS_NOTE
else:
    from geofencing import distance_m
    from health_sample import LABEL, THRESHOLDS_NOTE

Activity = Literal['resting', 'walking', 'wandering']
HR_THRESHOLD_BPM: Final = 110
TICK_S: Final = 5
STALE_AFTER_S: Final = 900
RAMP_S: Final = 180
MOVE_WINDOW_S: Final = 300
MOVE_MIN_M: Final = 10.0
LIFT_BPM: Final[Mapping[Activity, int]] = {'resting': 4, 'walking': 22, 'wandering': 56}
JITTER_BPM: Final = 3
MIN_BPM, MAX_BPM = 45, 180


@dataclass(frozen=True)
class Reading:
    timestamp: datetime
    latitude: float
    longitude: float
    geofence_state: str | None
    paused: bool
    scenario: str


def classify(reading: Reading, previous: Reading | None) -> Activity:
    if reading.scenario == 'wandering' or (reading.geofence_state == 'outside' and not reading.paused):
        return 'wandering'
    if previous is not None:
        elapsed = (reading.timestamp - previous.timestamp).total_seconds()
        if 0 < elapsed <= MOVE_WINDOW_S and float(distance_m(
            previous.latitude, previous.longitude, reading.latitude, reading.longitude
        )) >= MOVE_MIN_M:
            return 'walking'
    return 'resting'


def current_activity(readings: Sequence[Reading], now: datetime) -> tuple[Activity, datetime | None]:
    eligible = [reading for reading in readings if reading.timestamp <= now]
    if not eligible or (now - eligible[0].timestamp).total_seconds() > STALE_AFTER_S:
        return 'resting', None
    activity = classify(eligible[0], eligible[1] if len(eligible) > 1 else None)
    since = eligible[0].timestamp
    for index in range(1, len(eligible)):
        previous = eligible[index + 1] if index + 1 < len(eligible) else None
        if classify(eligible[index], previous) != activity:
            break
        since = eligible[index].timestamp
    return activity, since


def jitter(seed: str, now: datetime) -> int:
    tick = math.floor(now.timestamp() / TICK_S)
    digest = hashlib.sha256(f'{seed}:{tick}'.encode()).digest()
    return int.from_bytes(digest[:4], 'big') % (2 * JITTER_BPM + 1) - JITTER_BPM


def heart_rate(resting_bpm: int, activity: Activity, since: datetime | None, now: datetime, seed: str) -> int:
    base = resting_bpm + LIFT_BPM['resting']
    target = resting_bpm + LIFT_BPM[activity]
    ramp = 1.0 if since is None else max(0.0, min(1.0, (now - since).total_seconds() / RAMP_S))
    bpm = round(base + (target - base) * ramp) + jitter(seed, now)
    return max(MIN_BPM, min(MAX_BPM, bpm))


def live_sample(patient_id: str, now: datetime, readings: Sequence[Reading], resting_bpm: int) -> dict[str, Any]:
    activity, since = current_activity(readings, now)
    bpm = heart_rate(resting_bpm, activity, since, now, patient_id)
    return {
        'patient_id': patient_id, 'sample': True, 'label': LABEL,
        'at': now.astimezone(timezone.utc).isoformat(timespec='seconds'), 'tick_s': TICK_S,
        'activity': activity,
        'activity_since': since.astimezone(timezone.utc).isoformat(timespec='seconds') if since else None,
        'heart_rate': {'bpm': bpm, 'unit': 'bpm', 'resting_bpm': resting_bpm,
                       'threshold_bpm': HR_THRESHOLD_BPM, 'above_threshold': bpm > HR_THRESHOLD_BPM},
        'thresholds_note': THRESHOLDS_NOTE,
    }
