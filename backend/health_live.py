"""Deterministic live sample heart rate for the Health tab.

The number is SAMPLE data, never from a device. The warning threshold is the person's
sample resting rate plus a margin, not a fixed 110 bpm:

  threshold = clamp(resting + SAFEZONE_HR_MARGIN_BPM, FLOOR, CEILING)

Defaults: margin 40, floor 100, ceiling 150. Reasoning is in docs/ALERT_LADDER.md.
"""
import hashlib
import math
import os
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
TICK_S: Final = 5
STALE_AFTER_S: Final = 900  # activity falls back to resting after this (demo seconds)
RAMP_S: Final = 180
MOVE_WINDOW_S: Final = 300
MOVE_MIN_M: Final = 10.0
LIFT_BPM: Final[Mapping[Activity, int]] = {'resting': 4, 'walking': 22, 'wandering': 56}
JITTER_BPM: Final = 3
MIN_BPM, MAX_BPM = 45, 180

# Defaults; overridden by env (read at call time so tests can set them).
DEFAULT_MARGIN_BPM, DEFAULT_FLOOR_BPM, DEFAULT_CEILING_BPM = 40, 100, 150
DEFAULT_DEBOUNCE_S, DEFAULT_COOLDOWN_S = 30, 600
# Used when a provider has no resting rate (missing, null, zero or junk), e.g. a sparse Garmin export day.
DEFAULT_RESTING_BPM: Final = 70
RESTING_MIN_BPM, RESTING_MAX_BPM = 25, 200  # anything outside is treated as missing (athletes can rest near 40)
# Must match frontend/lib/caregiver/config.ts (STALE_AFTER_S / DEMO_STALE_AFTER_S).
SIGNAL_STALE_S, DEMO_SIGNAL_STALE_S = 30, 8


def _env_int(name: str, default: int, minimum: int, maximum: int) -> int:
    raw = os.environ.get(name, '').strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(minimum, min(maximum, value))


def margin_bpm() -> int:
    return _env_int('SAFEZONE_HR_MARGIN_BPM', DEFAULT_MARGIN_BPM, 1, 80)


def floor_bpm() -> int:
    return _env_int('SAFEZONE_HR_THRESHOLD_FLOOR_BPM', DEFAULT_FLOOR_BPM, 40, 160)


def ceiling_bpm() -> int:
    return _env_int('SAFEZONE_HR_THRESHOLD_CEILING_BPM', DEFAULT_CEILING_BPM, 80, 200)


def debounce_s() -> int:
    return _env_int('SAFEZONE_HR_DEBOUNCE_S', DEFAULT_DEBOUNCE_S, 0, 3600)


def cooldown_s() -> int:
    return _env_int('SAFEZONE_HR_COOLDOWN_S', DEFAULT_COOLDOWN_S, 0, 86_400)


def resting_or_default(resting_bpm: object) -> int:
    """A usable resting rate: the provider's value when it is a plausible number, otherwise the default."""
    try:
        value = int(resting_bpm)  # type: ignore[call-overload]
    except (TypeError, ValueError):
        return DEFAULT_RESTING_BPM
    return value if RESTING_MIN_BPM <= value <= RESTING_MAX_BPM else DEFAULT_RESTING_BPM


def threshold_bpm(resting_bpm: int | None) -> int:
    """Warning threshold: resting + margin, then clamped to the floor and ceiling. Missing resting -> default."""
    low, high = floor_bpm(), ceiling_bpm()
    if high < low:
        low, high = high, low
    return max(low, min(high, resting_or_default(resting_bpm) + margin_bpm()))


def signal_stale_after_s(demo: bool, speed: float = 1.0) -> float:
    """Seconds on the API clock without a reading before the signal counts as lost (same rule as Home)."""
    return (DEMO_SIGNAL_STALE_S if demo else SIGNAL_STALE_S) * max(1.0, float(speed))


@dataclass(frozen=True)
class Reading:
    timestamp: datetime
    latitude: float
    longitude: float
    geofence_state: str | None
    paused: bool
    scenario: str
    location_id: int = 0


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


def is_moving(readings: Sequence[Reading], now: datetime) -> bool:
    """True when the two newest eligible readings are far enough apart to count as movement."""
    eligible = [reading for reading in readings if reading.timestamp <= now]
    if len(eligible) < 2:
        return False
    latest, previous = eligible[0], eligible[1]
    elapsed = (latest.timestamp - previous.timestamp).total_seconds()
    return 0 < elapsed <= MOVE_WINDOW_S and float(distance_m(
        previous.latitude, previous.longitude, latest.latitude, latest.longitude
    )) >= MOVE_MIN_M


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


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec='seconds')


def live_sample(patient_id: str, now: datetime, readings: Sequence[Reading], resting_bpm: int | None,
                stale_after_s: float | None = None) -> dict[str, Any]:
    resting_bpm = resting_or_default(resting_bpm)
    eligible = [reading for reading in readings if reading.timestamp <= now]
    last = eligible[0] if eligible else None
    window = STALE_AFTER_S if stale_after_s is None else stale_after_s
    stale = last is not None and (now - last.timestamp).total_seconds() > window
    activity, since = current_activity(readings, now)
    # Once the signal is stale, freeze the ramp at the last reading so the number does not keep rising.
    eval_at = last.timestamp if (last is not None and stale) else now
    bpm = heart_rate(resting_bpm, activity, since, eval_at, patient_id)
    limit = threshold_bpm(resting_bpm)
    return {
        'patient_id': patient_id, 'sample': True, 'label': LABEL,
        'at': iso(now), 'tick_s': TICK_S,
        'activity': activity,
        'activity_since': iso(since) if since else None,
        'last_reading_at': iso(last.timestamp) if last else None,
        'stale': stale,
        'moving': is_moving(readings, now),
        'heart_rate': {'bpm': bpm, 'unit': 'bpm', 'resting_bpm': resting_bpm,
                       'threshold_bpm': limit, 'above_threshold': bpm > limit},
        'thresholds_note': THRESHOLDS_NOTE,
    }
