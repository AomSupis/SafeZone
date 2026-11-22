from datetime import datetime, timedelta, timezone

import numpy as np
import pytest

from ml.assess import assess_latest, replay_journey
from ml.context_features import RouteReference
from ml.quality import QualityPolicy, check_quality, timestamp


def observations(count=30):
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    return [dict(latitude=0, longitude=i*.00001, accuracy_m=8,
        timestamp=(start+timedelta(seconds=i*5)).isoformat()) for i in range(count)]


class SpyModel:
    def __init__(self):
        self.calls = []

    def score_samples(self, windows):
        self.calls.append(windows)
        return np.full(len(windows), -.4)


def bundle(kind='route_short'):
    return dict(model=SpyModel(), reference=RouteReference({'reference':observations(100)}),
        kind=kind, windows=dict(short=12,long=48,stride=3), threshold=.6)


def test_empty_short_and_quality_boundary():
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    assert check_quality([], now)['state'] == 'insufficient_data'
    rows = observations(11)
    assert check_quality(rows, timestamp(rows[-1]))['state'] == 'insufficient_data'
    rows = observations(12)
    rows[-1]['accuracy_m'] = 25
    assert check_quality(rows, timestamp(rows[-1]))['state'] == 'usable'
    rows[-1]['accuracy_m'] = 25.001
    assert check_quality(rows, timestamp(rows[-1]))['state'] == 'low_accuracy'


def test_clock_staleness_future_and_recovery():
    rows = observations(12)
    latest = timestamp(rows[-1])
    assert check_quality(rows, latest+timedelta(seconds=30))['state'] == 'usable'
    assert check_quality(rows, latest+timedelta(seconds=31))['state'] == 'stale'
    assert check_quality(rows, latest-timedelta(seconds=6))['state'] == 'invalid_data'
    with pytest.raises(ValueError):
        check_quality(rows, latest.replace(tzinfo=None))


@pytest.mark.parametrize('interruption', ['gap', 'accuracy'])
def test_recovery_requires_full_reliable_window(interruption):
    rows = observations(40)
    if interruption == 'gap':
        for row in rows[20:]:
            row['timestamp'] = (timestamp(row)+timedelta(seconds=120)).isoformat()
    else:
        rows[19]['accuracy_m'] = 50
    before = check_quality(rows[:31], timestamp(rows[30]))
    assert before['state'] == 'insufficient_data'
    assert before['reliable_points'] == 11
    after = check_quality(rows[:32], timestamp(rows[31]))
    assert after['state'] == 'usable'
    assert after['segment'] == rows[20:32]


@pytest.mark.parametrize('state', ['stale','low_accuracy','insufficient_data','invalid_data'])
def test_withheld_never_calls_model_or_returns_safe(state):
    model = bundle()
    rows = observations(12)
    now = timestamp(rows[-1])
    if state == 'stale':
        now += timedelta(seconds=31)
    elif state == 'low_accuracy':
        rows[-1]['accuracy_m'] = 50
    elif state == 'insufficient_data':
        rows = rows[-4:]
    else:
        rows[-1]['latitude'] = float('nan')
    result = assess_latest(model, rows, now)
    assert result['quality']['state'] == state
    assert result['status'] == 'unable_to_assess'
    assert result['score'] is None and result['flagged'] is None
    assert result['quality']['reasons']
    assert model['model'].calls == []


def test_mixed_patients_and_duplicate_timestamps_rejected():
    rows = observations(12)
    rows[0]['patient_id'] = 'a'
    rows[-1]['patient_id'] = 'b'
    assert check_quality(rows, timestamp(rows[-1]))['state'] == 'invalid_data'
    rows = observations(12)
    rows[2]['timestamp'] = rows[1]['timestamp']
    assert check_quality(rows, timestamp(rows[-1]))['state'] == 'invalid_data'


def test_replay_never_extracts_across_gap_and_resets_stride(monkeypatch):
    import ml.assess as module
    rows = observations(40)
    for row in rows[20:]:
        row['timestamp'] = (timestamp(row)+timedelta(seconds=120)).isoformat()
    original = module.contextual_windows
    captured = []
    def guarded(points, *args, **kwargs):
        captured.append(points)
        assert all((timestamp(b)-timestamp(a)).total_seconds() <= 30 for a,b in zip(points,points[1:]))
        return original(points,*args,**kwargs)
    monkeypatch.setattr(module, 'contextual_windows', guarded)
    model = bundle()
    result = replay_journey(model, rows)
    assert result['quality_counts']['insufficient_data'] == 22
    assert result['quality_counts']['usable'] == 18
    assert result['scored_windows'] == 6
    assert captured[3] == rows[20:32]
    assert result['flagged'] is False
    assert result['coverage'] == .45


def test_replay_low_accuracy_is_unknown_not_negative():
    rows = observations(20)
    for row in rows:
        row['accuracy_m'] = 49
    model = bundle()
    result = replay_journey(model, rows)
    assert result['status'] == 'unable_to_assess'
    assert result['flagged'] is None
    assert result['coverage'] == 0
    assert result['quality_counts'] == {'low_accuracy':20}
    assert model['model'].calls == []


def test_long_model_requires_long_recovery():
    rows = observations(48)
    model = bundle('route_long')
    assert assess_latest(model, rows[:-1], timestamp(rows[-2]))['status'] == 'unable_to_assess'
    assert assess_latest(model, rows, timestamp(rows[-1]))['status'] == 'assessed'


@pytest.mark.parametrize('kwargs', [dict(max_accuracy_m=float('nan')), dict(max_gap_seconds=0),
    dict(stale_after_seconds=-1), dict(future_tolerance_seconds=float('inf'))])
def test_invalid_policy_rejected(kwargs):
    with pytest.raises(ValueError):
        QualityPolicy(**kwargs)
