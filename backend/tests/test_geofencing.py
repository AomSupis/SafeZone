import math
import pytest
from backend.geofencing import assess, distance_m

ZONE = dict(name='Home', latitude=0, longitude=0, radius_m=100)


def test_distances():
    assert distance_m(0, 0, 0, 0) == 0
    assert distance_m(0, 0, 1, 0) == pytest.approx(111194.93, abs=0.01)
    assert distance_m(0, 179.999, 0, -179.999) == pytest.approx(222.39, abs=0.01)
    assert math.isfinite(distance_m(90, 0, -90, 180))


@pytest.mark.parametrize('latitude,accuracy,state,level', [
    (0, 8, 'inside', 'LOW'), (0.002, 8, 'outside', 'REVIEW'),
    (0.0009, 15, 'uncertain', 'UNKNOWN'), (0, 200, 'uncertain', 'UNKNOWN'),
])
def test_accuracy(latitude, accuracy, state, level):
    result = assess(latitude, 0, accuracy, [ZONE])
    assert result['geofence_state'] == state
    assert result['risk_level'] == level
    assert result['reasons']


def test_union_and_unconfigured():
    other = dict(ZONE, latitude=1)
    assert assess(1, 0, 1, [ZONE, other])['geofence_state'] == 'inside'
    assert assess(0, 0, 0, [])['risk_level'] == 'UNKNOWN'


def test_crossings():
    assert assess(.002, 0, 1, [ZONE], 'inside')['crossing'] == 'exit'
    assert assess(0, 0, 1, [ZONE], 'outside')['crossing'] == 'entry'
    assert assess(.0009, 0, 15, [ZONE], 'inside')['crossing'] is None
    assert assess(.002, 0, 1, [ZONE], 'outside')['crossing'] is None
