"""Causal fixed-point windows; no labels, IDs, or calendar dates as features."""
import math
from datetime import datetime
from statistics import mean, pstdev

from simulator.generate_dataset import distance_m

FEATURE_NAMES = [
    'end_latitude', 'end_longitude', 'mean_speed_m_s', 'speed_std_m_s',
    'path_length_m', 'displacement_m', 'straightness', 'mean_turn_radians',
    'stationary_fraction', 'mean_accuracy_m',
]
FEATURE_VERSION = 'trajectory-window-v1'


def validate_points(rows):
    if not rows:
        raise ValueError('Empty journey')
    previous = None
    for row in rows:
        lat, lon, accuracy = (float(row[k]) for k in ('latitude', 'longitude', 'accuracy_m'))
        if not all(math.isfinite(v) for v in (lat, lon, accuracy)):
            raise ValueError('Non-finite GPS value')
        if not -90 <= lat <= 90 or not -180 <= lon <= 180 or not 0 <= accuracy <= 10000:
            raise ValueError('Invalid GPS coordinate or accuracy')
        timestamp = datetime.fromisoformat(row['timestamp'].replace('Z', '+00:00'))
        if timestamp.tzinfo is None or timestamp.utcoffset() is None:
            raise ValueError('Timestamps must include a timezone')
        if previous is not None and timestamp <= previous:
            raise ValueError('Journey timestamps must be strictly increasing')
        previous = timestamp


def window_features(rows):
    if len(rows) < 3:
        raise ValueError('At least three observations required')
    validate_points(rows)
    coords = [(float(r['latitude']), float(r['longitude'])) for r in rows]
    times = [datetime.fromisoformat(r['timestamp'].replace('Z', '+00:00')) for r in rows]
    distances = [distance_m(a, b) for a, b in zip(coords, coords[1:])]
    speeds = [d/(b-a).total_seconds() for d, a, b in zip(distances, times, times[1:])]
    length = sum(distances)
    displacement = distance_m(coords[0], coords[-1])
    headings = []
    for (lat1, lon1), (lat2, lon2) in zip(coords, coords[1:]):
        a, b, delta = map(math.radians, (lat1, lat2, lon2-lon1))
        headings.append(math.atan2(math.sin(delta)*math.cos(b),
            math.cos(a)*math.sin(b)-math.sin(a)*math.cos(b)*math.cos(delta)))
    turns = [abs(math.atan2(math.sin(b-a), math.cos(b-a)))
             for i, (a, b) in enumerate(zip(headings, headings[1:]))
             if distances[i] > .01 and distances[i+1] > .01]
    return [*coords[-1], mean(speeds), pstdev(speeds), length, displacement,
            min(1, displacement/length) if length else 0, mean(turns) if turns else 0,
            sum(speed < .2 for speed in speeds)/len(speeds),
            mean(float(row['accuracy_m']) for row in rows)]


def extract_windows(rows, window_size=12, stride=3):
    if window_size < 3 or stride < 1:
        raise ValueError('Window size must be >=3 and stride >=1')
    validate_points(rows)
    if len(rows) < window_size:
        raise ValueError('Journey is shorter than the feature window')
    return [window_features(rows[end-window_size:end])
            for end in range(window_size, len(rows)+1, stride)]
