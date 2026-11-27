from datetime import datetime, timedelta, timezone

from backend import health_live, health_sample
from backend.health_live import (
    HR_THRESHOLD_BPM,
    RAMP_S,
    Reading,
    classify,
    current_activity,
    heart_rate,
    jitter,
    live_sample,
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


def test_activity_thresholds():
    for resting in range(58, 79):
        for activity, expected in [('wandering', True), ('walking', False), ('resting', False)]:
            scenario = 'wandering' if activity == 'wandering' else 'normal'
            latitude = 0.00045 if activity == 'walking' else 0.0
            readings = [reading(-180, latitude, scenario=scenario), reading(-240)]
            result = live_sample('patient', NOW, readings, resting)
            assert result['activity'] == activity
            assert (result['heart_rate']['bpm'] > HR_THRESHOLD_BPM) is expected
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
    assert live_sample('p', NOW, [], 106)['heart_rate']['above_threshold'] is False
    assert live_sample('p', NOW, [], 107)['heart_rate']['above_threshold'] is True


def test_label():
    result = live_sample('p', NOW, [], 70)
    assert result['label'] == health_sample.LABEL == 'Sample data, not from a real device'
    assert result['sample'] is True


def test_clamp():
    assert heart_rate(10, 'resting', None, NOW, 'p') == 45
    assert heart_rate(170, 'wandering', None, NOW, 'p') == 180
