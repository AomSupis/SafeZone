from datetime import datetime, timedelta, timezone

from backend import health_live, health_sample
from backend.health_live import (
    RAMP_S,
    Reading,
    classify,
    current_activity,
    heart_rate,
    is_moving,
    jitter,
    live_sample,
    threshold_bpm,
)

NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)


def reading(seconds=0, latitude=0.0, state='inside', paused=False, scenario='normal'):
    return Reading(NOW + timedelta(seconds=seconds), latitude, 0.0, state, paused, scenario)


def test_determinism_and_jitter():
    assert live_sample('p', NOW, [], 70) == live_sample('p', NOW, [], 70)
    for tick in range(500):
        moment = NOW + timedelta(seconds=tick * 5)
        assert -3 <= jitter('p', moment) <= 3
        assert jitter('p', moment) == jitter('p', moment + timedelta(seconds=4, milliseconds=999))


def test_classification():
    previous = reading(-60)
    assert classify(reading(scenario='wandering'), None) == 'wandering'
    assert classify(reading(state='outside'), None) == 'wandering'
    assert classify(reading(latitude=0.00045, state='outside', paused=True), previous) == 'walking'
    assert classify(reading(latitude=0.00045), previous) == 'walking'
    assert classify(reading(latitude=0.000045), previous) == 'resting'
    assert classify(reading(latitude=0.00045), reading(-600)) == 'resting'
    assert classify(reading(), None) == 'resting'


def test_current_activity():
    assert current_activity([], NOW) == ('resting', None)
    assert current_activity([reading(-960)], NOW) == ('resting', None)
    readings = [reading(60, scenario='wandering'), reading(-1), reading(-2)]
    assert current_activity(readings, NOW) == ('resting', readings[2].timestamp)
    readings = [reading(-i * 60, scenario='wandering' if i < 3 else 'normal') for i in range(5)]
    assert current_activity(readings, NOW) == ('wandering', readings[2].timestamp)


def test_threshold_from_resting_rate(monkeypatch):
    monkeypatch.delenv('SAFEZONE_HR_MARGIN_BPM', raising=False)
    monkeypatch.delenv('SAFEZONE_HR_THRESHOLD_FLOOR_BPM', raising=False)
    monkeypatch.delenv('SAFEZONE_HR_THRESHOLD_CEILING_BPM', raising=False)
    # 70 + 40 = 110, inside the 100–150 band.
    assert threshold_bpm(70) == 110
    # Low resting is lifted to the floor, high resting is capped.
    assert threshold_bpm(50) == 100
    assert threshold_bpm(130) == 150
    monkeypatch.setenv('SAFEZONE_HR_MARGIN_BPM', '25')
    monkeypatch.setenv('SAFEZONE_HR_THRESHOLD_FLOOR_BPM', '90')
    monkeypatch.setenv('SAFEZONE_HR_THRESHOLD_CEILING_BPM', '140')
    assert threshold_bpm(70) == 95
    assert threshold_bpm(40) == 90
    assert threshold_bpm(120) == 140


def test_activity_thresholds(monkeypatch):
    monkeypatch.delenv('SAFEZONE_HR_MARGIN_BPM', raising=False)
    monkeypatch.delenv('SAFEZONE_HR_THRESHOLD_FLOOR_BPM', raising=False)
    monkeypatch.delenv('SAFEZONE_HR_THRESHOLD_CEILING_BPM', raising=False)
    for resting in range(58, 79):
        limit = threshold_bpm(resting)
        for activity, expected in [('wandering', True), ('walking', False), ('resting', False)]:
            scenario = 'wandering' if activity == 'wandering' else 'normal'
            latitude = 0.00045 if activity == 'walking' else 0.0
            readings = [reading(-180, latitude, scenario=scenario), reading(-240)]
            result = live_sample('patient', NOW, readings, resting)
            assert result['activity'] == activity
            assert result['heart_rate']['threshold_bpm'] == limit
            assert (result['heart_rate']['bpm'] > limit) is expected
            assert result['heart_rate']['above_threshold'] is expected


def test_ramp():
    since = NOW - timedelta(seconds=RAMP_S)
    values = []
    for seconds in range(0, RAMP_S + 1, 5):
        moment = since + timedelta(seconds=seconds)
        value = heart_rate(70, 'wandering', since, moment, 'p') - jitter('p', moment)
        values.append(value)
    assert values[0] == 74
    assert values[len(values) // 2] == 100
    assert values[-1] == 126
    assert values == sorted(values)


def test_threshold_boundary(monkeypatch):
    monkeypatch.setattr(health_live, 'jitter', lambda seed, now: 0)
    monkeypatch.setattr(health_live, 'threshold_bpm', lambda resting: 110)
    # Resting activity, jitter 0: bpm = resting + 4. 106 → 110 (not above), 107 → 111 (above).
    assert live_sample('p', NOW, [], 106)['heart_rate']['above_threshold'] is False
    assert live_sample('p', NOW, [], 107)['heart_rate']['above_threshold'] is True


def test_label_and_last_reading():
    result = live_sample('p', NOW, [], 70)
    assert result['label'] == health_sample.LABEL == 'Sample data, not from a real device'
    assert result['sample'] is True
    assert result['last_reading_at'] is None and result['stale'] is False and result['moving'] is False
    rows = [reading(0, 0.00045, state='outside'), reading(-60)]
    live = live_sample('p', NOW, rows, 70)
    assert live['last_reading_at'] == '2026-01-01T00:00:00+00:00'
    assert live['moving'] is True and live['activity'] == 'wandering'
    still = live_sample('p', NOW, [reading(0, state='outside')], 70)
    assert still['moving'] is False and still['activity'] == 'wandering'


def test_stale_signal_freezes_the_heart_rate(monkeypatch):
    monkeypatch.setattr(health_live, 'jitter', lambda seed, now: 0)
    # Wandering just started at NOW; 10 s later the rate has barely moved, 3 min later it has climbed.
    rows = [reading(0, state='outside')]
    early = live_sample('p', NOW + timedelta(seconds=10), rows, 70, stale_after_s=8)
    # 10 s > 8 s stale window: frozen at the last reading (ramp 0) even 3 min later.
    later = live_sample('p', NOW + timedelta(seconds=180), rows, 70, stale_after_s=8)
    fresh = live_sample('p', NOW + timedelta(seconds=180), rows, 70, stale_after_s=900)
    assert early['stale'] is True and later['stale'] is True
    assert early['heart_rate']['bpm'] == later['heart_rate']['bpm'] == 74
    assert fresh['stale'] is False and fresh['heart_rate']['bpm'] > later['heart_rate']['bpm']
    assert is_moving([reading(0, 0.00045), reading(-30)], NOW) is True
    assert is_moving([reading(0, 0.00045), reading(-400)], NOW) is False


def test_clamp():
    assert heart_rate(10, 'resting', None, NOW, 'p') == 45
    assert heart_rate(170, 'wandering', None, NOW, 'p') == 180


def test_missing_resting_rate_uses_the_default(monkeypatch):
    """R2-N3: threshold_bpm(None) used to raise. Missing/zero/junk resting rates fall back to the default."""
    for name in ('SAFEZONE_HR_MARGIN_BPM', 'SAFEZONE_HR_THRESHOLD_FLOOR_BPM', 'SAFEZONE_HR_THRESHOLD_CEILING_BPM'):
        monkeypatch.delenv(name, raising=False)
    expected = health_live.threshold_bpm(health_live.DEFAULT_RESTING_BPM)
    for missing in (None, 0, 'abc', -5, 400):
        assert health_live.threshold_bpm(missing) == expected
    now = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    live = health_live.live_sample('p', now, [reading()], None)
    assert live['heart_rate']['resting_bpm'] == health_live.DEFAULT_RESTING_BPM
    assert live['heart_rate']['threshold_bpm'] == expected
