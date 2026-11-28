"""N3: a zone exit while another incident (heart rate or companion help) is open still tells the family, exactly once.

Deliveries are counted in both orders: heart rate first then the exit, and the exit first then heart rate.
"""
from datetime import datetime, timedelta, timezone

import pytest

from backend.clock import clock
from backend.ladder.store import DEFAULT_RECIPIENTS
from backend.tests.test_api import client  # noqa: F401

P = 'p'
ZONE = {'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]}
RECIPIENTS = len([r for r in DEFAULT_RECIPIENTS if 'line' in r.channels])


T0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def demo_clock(monkeypatch):
    """Frozen demo clock that the test moves itself, with the shipped HR defaults (debounce 30 s, ramp 180 s)."""
    monkeypatch.setenv('SAFEZONE_HELP_COOLDOWN_S', '600')
    clock.enabled = True
    clock.reset()
    clock.set(to=T0 - timedelta(seconds=60), speed=0.0)
    yield
    clock.enabled = False
    clock.reset()


def at(client, s, lat, scenario='normal'):
    """A reading `s` demo seconds after T0, with the clock moved there."""
    clock.set(to=T0 + timedelta(seconds=s))
    assert client.post('/locations', json=dict(patient_id=P, latitude=lat, longitude=0, timestamp=(T0 + timedelta(seconds=s)).isoformat(),
                                               accuracy_m=5, scenario=scenario)).status_code == 201


def incidents(client):
    return client.get(f'/patients/{P}/incidents').json()


def waves(incident):
    """[(step kind, LINE deliveries)] for every step that sent LINE."""
    out = [(s['kind'], sum(1 for d in s['deliveries'] if d['channel'] == 'line')) for s in incident['steps']]
    return [w for w in out if w[1]]


def alert_kinds(client):
    return sorted(a['kind'] for a in client.get(f'/patients/{P}/alerts').json())


def test_zone_exit_after_a_heart_rate_incident_sends_one_zone_wave(client):
    client.put(f'/patients/{P}/safe-zones', json=ZONE)
    for s in range(-20, 200, 10):  # a sustained spike while she is still inside the zone (wandering readings at home)
        at(client, s, 0, 'wandering')
    hr = incidents(client)
    assert len(hr) == 1 and alert_kinds(client) == ['heart_rate']
    assert waves(hr[0]) == [('line', RECIPIENTS)]  # the heart-rate LINE
    at(client, 200, 0.004, 'wandering')  # she leaves the zone
    after = incidents(client)
    assert [i['id'] for i in after] == [hr[0]['id']], 'no second incident'
    assert alert_kinds(client) == ['heart_rate', 'zone']
    assert waves(after[0]) == [('line', RECIPIENTS), ('zone_exit', RECIPIENTS)]
    assert 'left her safe zone' in next(s for s in after[0]['steps'] if s['kind'] == 'zone_exit')['note']
    at(client, 210, 0, 'wandering')  # back in, out again: no further wave
    at(client, 220, 0.004, 'wandering')
    assert waves(incidents(client)[0]) == [('line', RECIPIENTS), ('zone_exit', RECIPIENTS)]
    assert len(incidents(client)) == 1


def test_heart_rate_after_a_zone_exit_still_sends_one_heart_rate_wave(client):
    client.put(f'/patients/{P}/safe-zones', json=ZONE)
    at(client, -10, 0)
    at(client, 0, 0.004, 'wandering')  # the exit opens the incident
    zone = incidents(client)
    assert len(zone) == 1 and alert_kinds(client) == ['zone']
    assert waves(zone[0]) == [('line', RECIPIENTS)]
    for s in range(10, 230, 10):
        at(client, s, 0.004 + s * 0.000004, 'wandering')
    after = incidents(client)
    assert [i['id'] for i in after] == [zone[0]['id']]
    assert waves(after[0]) == [('line', RECIPIENTS), ('health', RECIPIENTS)]
    assert alert_kinds(client) == ['zone']
    at(client, 230, 0, 'wandering')  # back inside and out again: the exit opened this incident, so no new wave
    at(client, 240, 0.005, 'wandering')
    assert waves(incidents(client)[0]) == [('line', RECIPIENTS), ('health', RECIPIENTS)]
    assert len(incidents(client)) == 1


def test_zone_exit_after_a_companion_help_incident_sends_one_zone_wave(client):
    client.put(f'/patients/{P}/safe-zones', json=ZONE)
    at(client, -30, 0)
    sid = client.post(f'/patients/{P}/companion/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': 's1'}).json()['id']
    assert client.post(f'/patients/{P}/companion/sessions/{sid}/messages',
                       json={'text': 'I need help', 'client_id': 'm1', 'language': 'en'}).status_code == 200
    help_incident = incidents(client)
    assert len(help_incident) == 1 and alert_kinds(client) == ['care_help']
    at(client, 10, 0.004)
    after = incidents(client)
    assert [i['id'] for i in after] == [help_incident[0]['id']]
    assert waves(after[0]) == [('line', RECIPIENTS), ('zone_exit', RECIPIENTS)]
    assert alert_kinds(client) == ['care_help', 'zone']


def test_a_zone_exit_that_opens_its_own_incident_is_unchanged(client):
    client.put(f'/patients/{P}/safe-zones', json=ZONE)
    at(client, -10, 0)
    at(client, 0, 0.004)
    only = incidents(client)
    assert len(only) == 1 and waves(only[0]) == [('line', RECIPIENTS)]
    assert [s['kind'] for s in only[0]['steps']] == ['line']
