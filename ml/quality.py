"""Explicit GPS quality policy for offline assessment, independent of model scores."""
from dataclasses import asdict, dataclass
from datetime import datetime
import math

from .features import validate_points


@dataclass(frozen=True)
class QualityPolicy:
    max_accuracy_m: float = 25
    max_gap_seconds: float = 30
    stale_after_seconds: float = 30
    future_tolerance_seconds: float = 5

    def __post_init__(self):
        values = asdict(self)
        if any(not math.isfinite(v) or v < 0 for v in values.values()):
            raise ValueError('Quality limits must be finite and non-negative')
        if self.max_gap_seconds == 0 or self.stale_after_seconds == 0:
            raise ValueError('Gap and stale limits must be positive')


def timestamp(row):
    return datetime.fromisoformat(row['timestamp'].replace('Z', '+00:00'))


def check_quality(rows, now, required=12, policy=None):
    """Return state plus a contiguous reliable suffix, never interpolate gaps.

    Caller supplies an aware clock. Historical replay must explicitly use the
    observation's timestamp; live-like assessment must use its actual as-of time.
    """
    policy = policy or QualityPolicy()
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError('Assessment time must include a timezone')
    if required < 3:
        raise ValueError('At least three reliable observations are required')

    def result(state, reason, segment=None):
        segment = segment or []
        return dict(state=state, reasons=[reason], reliable_points=len(segment),
                    required_points=required, segment=segment)

    if not rows:
        return result('insufficient_data', 'No GPS observations are available.')
    try:
        validate_points(rows)
        for field in ('journey_id', 'patient_id'):
            if len({row[field] for row in rows if field in row}) > 1:
                raise ValueError('Mixed patients or journeys')
    except (ValueError, TypeError, KeyError, AttributeError) as exc:
        return result('invalid_data', f'GPS observations are invalid: {exc}.')
    age = (now-timestamp(rows[-1])).total_seconds()
    if age < -policy.future_tolerance_seconds:
        return result('invalid_data', 'Latest GPS timestamp is in the future.')
    if age > policy.stale_after_seconds:
        return result('stale', 'Latest GPS observation is too old for a current assessment.')
    if float(rows[-1]['accuracy_m']) > policy.max_accuracy_m:
        return result('low_accuracy', 'Latest GPS accuracy exceeds the configured quality limit.')
    start = len(rows)-1
    boundary = 'Not enough observations have arrived.'
    while start > 0:
        previous, current = rows[start-1], rows[start]
        if float(previous['accuracy_m']) > policy.max_accuracy_m:
            boundary = 'Reliable observations are still accumulating after a low-accuracy reading.'
            break
        if (timestamp(current)-timestamp(previous)).total_seconds() > policy.max_gap_seconds:
            boundary = 'Reliable observations are still accumulating after a GPS signal gap.'
            break
        start -= 1
    segment = rows[start:]
    if len(segment) < required:
        return result('insufficient_data', boundary, segment)
    return result('usable', 'Enough recent, contiguous observations meet the configured quality limits.', segment)
