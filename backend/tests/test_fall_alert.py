"""Fall detection framework: a simulated 'fall_detected' event rides the EXISTING ladder like a heart-rate spike.

No LINE wording of its own: every LINE step it creates carries the ladder's generic note. No network.
"""
import urllib.request
from datetime import datetime, timedelta, timezone

import pytest

from backend.fall_alert import ALERT_KIND, ALERT_MESSAGE
from backend.ladder import service as ladder
from backend.ladder.store import DEFAULT_RECIPIENTS
from backend.tests.test_api import client, configure  # noqa: F401
from backend.tests.test_demo import demo  # noqa: F401

P = 'p'
FALL = f'/patients/{P}/health/fall'
LINE_RECIPIENTS = len([r for r in DEFAULT_RECIPIENTS if 'line' in r.channels])


@pytest.fixture(autouse=True)
def _offline(monkeypatch):
    monkeypatch.setenv('SAFEZONE_FALL_COOLDOWN_S', '600')
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)

    def refuse(*args, **kwargs):
        raise AssertionError('no network in fall tests')
    monkeypatch.setattr(urllib.request, 'urlopen', refuse)
    from backend import line_notify
    monkeypatch.setattr(line_notify, 'push', refuse)


def now(c):
    return datetime.fromisoformat(c.get('/demo/clock').json()['now'])


def reading(c, lat=0.0, at=None):
    at = at or now(c)
    r = c.post('/locations', json=dict(patient_id=P, latitude=lat, longitude=0, timestamp=at.isoformat(), accuracy_m=5, scenario='normal'))
    assert r.status_code == 201, r.text


def jump(c, moment):
    assert c.post('/demo/clock', json={'to': moment.isoformat(), 'speed': 0}).status_code == 200


def incidents(c):
    return c.get(f'/patients/{P}/incidents').json()


def line_steps(incident):
    return [s for s in incident['steps'] if any(d['channel'] == 'line' for d in s['deliveries'])]


def test_a_fall_opens_one_incident_with_the_generic_line_wave_then_the_call(demo):
    configure(demo)
    start = datetime(2026, 11, 28, 3, 0, tzinfo=timezone.utc)
    jump(demo, start)
    reading(demo, at=start)
    r = demo.post(FALL)
    assert r.status_code == 200 and r.json() == {'result': 'opened'}
    [inc] = incidents(demo)
    assert inc['status'] == 'open'
    [wave] = line_steps(inc)
    assert wave['kind'] == 'line' and wave['note'].startswith(ladder.LINE_NOTE)
    assert 'fall' not in wave['note'].lower(), 'no new LINE wording'
    assert sum(1 for d in wave['deliveries'] if d['channel'] == 'line') == LINE_RECIPIENTS
    [alert] = demo.get(f'/patients/{P}/alerts').json()
    assert alert['kind'] == ALERT_KIND and alert['message'] == ALERT_MESSAGE
    assert 'not confirmed' in alert['message']
    # The call is the usual next rung, after CALL_AFTER.
    jump(demo, start + timedelta(minutes=6))
    assert any(s['kind'] == 'call' for s in incidents(demo)[0]['steps'])


def test_repeats_are_debounced_and_idempotent(demo):
    configure(demo)
    start = datetime(2026, 11, 28, 3, 0, tzinfo=timezone.utc)
    jump(demo, start)
    reading(demo, at=start)
    assert demo.post(FALL).json()['result'] == 'opened'
    assert demo.post(FALL).json()['result'] == 'debounced'
    jump(demo, start + timedelta(minutes=11))
    assert demo.post(FALL).json()['result'] == 'exists'  # still the same open fall incident: no second wave
    [inc] = incidents(demo)
    assert len(line_steps(inc)) == 1
    assert len(demo.get(f'/patients/{P}/alerts').json()) == 1


def test_a_fall_during_an_open_zone_incident_attaches_one_step(demo):
    configure(demo)
    start = datetime(2026, 11, 28, 3, 0, tzinfo=timezone.utc)
    jump(demo, start)
    reading(demo, at=start)
    reading(demo, lat=.01, at=start + timedelta(seconds=30))  # left the zone: a zone-exit incident opens
    jump(demo, start + timedelta(minutes=1))
    assert len(incidents(demo)) == 1
    assert demo.post(FALL).json()['result'] == 'attached'
    jump(demo, start + timedelta(minutes=12))
    assert demo.post(FALL).json()['result'] == 'exists'
    [inc] = incidents(demo)
    falls = [s for s in inc['steps'] if s['kind'] == 'fall']
    assert len(falls) == 1 and falls[0]['note'] == ladder.LINE_NOTE
    timeline = demo.get(f'/patients/{P}/timeline').json()
    assert any(e['payload'].get('step') == 'fall' for d in timeline['days'] for e in d['items'])


def test_found_closes_it_and_reset_clears_the_cooldown(demo):
    configure(demo)
    start = datetime(2026, 11, 28, 3, 0, tzinfo=timezone.utc)
    jump(demo, start)
    reading(demo, at=start)
    demo.post(FALL)
    [inc] = incidents(demo)
    assert demo.post(f"/patients/{P}/incidents/{inc['id']}/found", json={'by': 'Nok'}).status_code == 200
    assert incidents(demo)[0]['status'] == 'found'
    rows = [e for d in demo.get(f'/patients/{P}/timeline').json()['days'] for e in d['items'] if e['kind'] == 'alert']
    assert rows and rows[0]['title'] == 'Possible fall (simulated)' and rows[0]['state'] == 'found'
    assert demo.post('/demo/reset', json={'patient_id': P, 'reset_clock': False}).status_code == 200
    reading(demo)
    assert demo.post(FALL).json()['result'] == 'opened'


def test_no_fresh_reading_is_409_and_demo_off_is_404(demo, client):  # noqa: F811
    configure(demo)
    assert demo.post(FALL).status_code == 409  # nothing to hang the alert on
    assert incidents(demo) == []
    from backend.clock import clock
    clock.enabled = False
    try:
        assert client.post(FALL).status_code == 404
    finally:
        clock.enabled = True
