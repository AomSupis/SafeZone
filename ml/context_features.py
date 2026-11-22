"""Training-only route references and causal movement context."""
import numpy as np
from sklearn.neighbors import BallTree

from .features import FEATURE_NAMES, validate_points, window_features

RADIUS_M = 6371000
ROUTE_NAMES = ['route_distance_end_m', 'route_distance_mean_m',
               'route_distance_max_m', 'route_outside_30m_fraction']
LONG_NAMES = ['long_path_length_m', 'long_displacement_m', 'long_straightness',
              'long_mean_turn_radians']


class RouteReference:
    """Observed reference points, not a road network or a safety boundary."""
    def __init__(self, journeys):
        if not journeys:
            raise ValueError('Route reference requires normal training journeys')
        coordinates = []
        for rows in journeys.values():
            validate_points(rows)
            coordinates.extend((float(r['latitude']), float(r['longitude'])) for r in rows)
        self.tree = BallTree(np.radians(coordinates), metric='haversine')
        self.point_count = len(coordinates)

    def distances(self, rows):
        coordinates = np.radians([(float(r['latitude']), float(r['longitude'])) for r in rows])
        distances, _ = self.tree.query(coordinates, k=1)
        return distances[:, 0]*RADIUS_M


def feature_names(kind):
    if kind not in ('baseline', 'route_short', 'route_long'):
        raise ValueError('Unknown feature configuration')
    return FEATURE_NAMES + (ROUTE_NAMES if kind != 'baseline' else []) + (LONG_NAMES if kind == 'route_long' else [])


def contextual_windows(rows, reference, kind, short=12, long=48, stride=3):
    feature_names(kind)
    if short < 3 or long < short or stride < 1:
        raise ValueError('Require long >= short >= 3 and stride >= 1')
    validate_points(rows)
    required = long if kind == 'route_long' else short
    if len(rows) < required:
        raise ValueError(f'Journey shorter than required window: {required}')
    distances = reference.distances(rows) if kind != 'baseline' else None
    windows = []
    for end in range(required, len(rows)+1, stride):
        values = window_features(rows[end-short:end])
        if distances is not None:
            recent = distances[end-short:end]
            values += [float(recent[-1]), float(recent.mean()), float(recent.max()),
                       float((recent > 30).mean())]
        if kind == 'route_long':
            context = window_features(rows[end-long:end])
            values += [context[i] for i in (4, 5, 6, 7)]
        windows.append(values)
    return windows
