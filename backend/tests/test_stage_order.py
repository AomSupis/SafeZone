"""The stage story, on the demo clock with the shipped defaults: zone LINE, then heart-rate LINE, then the call.

No env overrides: if someone changes SAFEZONE_CALL_AFTER_S or the HR debounce/ramp defaults so the order breaks,
this fails. Readings arrive every `interval` demo seconds, the way the demo console posts them.
"""
from datetime import datetime, timedelta, timezone

import pytest

from backend.clock import clock
from backend.tests.test_api import client  # noqa: F401

T0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)


def _post(client, at, lat, scenario):
    r = client.post('/locations', json=dict(patient_id='stage', latitude=lat, longitude=0, timestamp=at.isoformat(),
                                            accuracy_m=5, scenario=scenario))
    assert r.status_code == 201


@pytest.mark.parametrize('speed,interval', [(1.0, 5), (10.0, 10)])
def test_stage_order_is_zone_line_then_heart_rate_line_then_call(client, speed, interval):
    try:
        clock.enabled = True
        clock.reset()
        clock.set(to=T0 - timedelta(seconds=60), speed=0.0)  # frozen: this test moves time itself
        client.put('/patients/stage/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
        _post(client, T0 - timedelta(seconds=60), 0, 'normal')
        events = []  # (demo seconds after exit, what)
        for s in range(0, 420, interval):  # walking away from home, a reading every `interval` demo seconds
            clock.set(to=T0 + timedelta(seconds=s))
            _post(client, T0 + timedelta(seconds=s), 0.0035 + s * 0.000004, 'wandering')
            incident = client.get('/patients/stage/incidents').json()
            assert len(incident) == 1, f'one incident only (t+{s}s)'
        incident = client.get('/patients/stage/incidents').json()[0]
        for step in incident['steps']:
            at = (datetime.fromisoformat(step['at']) - T0).total_seconds()
            for d in step['deliveries']:
                events.append((at, step['kind'], d['channel']))
        kinds = [e[1] for e in sorted(events)]
        assert [k for i, k in enumerate(kinds) if k not in kinds[:i]] == ['line', 'health', 'call'], events
        line_at = next(e[0] for e in events if e[1] == 'line')
        health_at = next(e[0] for e in events if e[1] == 'health')
        call_at = next(e[0] for e in events if e[1] == 'call')
        assert line_at <= 5 < health_at < call_at, (line_at, health_at, call_at)
        assert health_at <= call_at - 60, 'the audience needs time to see the heart-rate step before the call'
        # LINE deliveries: one wave for the zone exit, one for the heart rate; one call delivery.
        count = lambda kind, channel: sum(1 for e in events if e[1] == kind and e[2] == channel)  # noqa: E731
        assert count('line', 'line') == count('health', 'line') >= 1
        assert count('call', 'call') == 1
        assert incident['steps'][0]['kind'] == 'line' and incident['stage'] == 'calling'
    finally:
        clock.enabled = False
        clock.reset()
