from datetime import datetime, timedelta, timezone
import math

import pytest
from ml.features import window_features, extract_windows, FEATURE_NAMES


def rows(count=12, moving=True):
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    return [dict(latitude=0, longitude=i*.00001 if moving else 0,
                 accuracy_m=8, timestamp=(start+timedelta(seconds=i)).isoformat()) for i in range(count)]


def test_straight_walk_and_stationary():
    f = dict(zip(FEATURE_NAMES, window_features(rows())))
    assert f['mean_speed_m_s'] == pytest.approx(1.111949, rel=1e-5)
    assert f['straightness'] == pytest.approx(1)
    assert f['mean_turn_radians'] == pytest.approx(0)
    stationary = dict(zip(FEATURE_NAMES, window_features(rows(moving=False))))
    assert stationary['path_length_m'] == 0
    assert stationary['stationary_fraction'] == 1
    assert all(math.isfinite(v) for v in stationary.values())


def test_windows_are_causal_and_ignore_labels():
    points = rows(18)
    first = extract_windows(points)
    points[-1]['longitude'] = 1
    for row in points:
        row.update(scenario='wandering', journey_id='different', split='test')
    second = extract_windows(points)
    assert len(first) == 3
    assert first[:2] == second[:2]
    assert first[-1] != second[-1]


@pytest.mark.parametrize('change', [dict(latitude=float('nan')), dict(longitude=181),
    dict(accuracy_m=-1), dict(timestamp='2026-01-01T00:00:00')])
def test_bad_readings_rejected(change):
    points = rows()
    points[3].update(change)
    with pytest.raises(ValueError):
        extract_windows(points)


def test_duplicate_time_and_short_journey():
    points = rows()
    points[3]['timestamp'] = points[2]['timestamp']
    with pytest.raises(ValueError):
        extract_windows(points)
    with pytest.raises(ValueError):
        extract_windows(rows(3))
