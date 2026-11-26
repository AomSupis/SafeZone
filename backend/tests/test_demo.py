import time
import pytest
from backend.clock import clock
from backend.tests.test_api import client, configure  # noqa: F401  (fixture and helper)
from backend.tests.test_outings import DAY, outing_body

NOON = f'{DAY}T12:00:00Z'


@pytest.fixture
def demo(client):  # noqa: F811
    clock.enabled = True
    clock.reset()
    yield client
    clock.enabled = False
    clock.reset()


def jump(client, hhmm, speed=None):
    body = {'to': f'{DAY}T{hhmm}:00Z'}
    if speed is not None:
        body['speed'] = speed
    response = client.post('/demo/clock', json=body)
    assert response.status_code == 200, response.text
    return response.json()


def test_demo_controls_are_off_by_default(client):  # noqa: F811
    assert client.get('/demo/clock').json()['enabled'] is False
    assert client.post('/demo/clock', json={'speed': 20}).status_code == 404
    assert client.post('/demo/reset', json={}).status_code == 404


def test_speed_and_jump(demo):
    jump(demo, '12:00', speed=60)
    time.sleep(0.2)
    snap = demo.get('/demo/clock').json()
    assert snap['enabled'] and snap['speed'] == 60
    elapsed = (time.mktime(time.strptime(snap['now'][:19], '%Y-%m-%dT%H:%M:%S')) - time.mktime(time.strptime(NOON[:19], '%Y-%m-%dT%H:%M:%S')))
    assert 8 <= elapsed <= 40          # about 12 s of demo time for 0.2 s real, with slack for slow runners
    assert demo.post('/demo/clock', json={'speed': 5000}).status_code == 422
    assert demo.post('/demo/clock', json={'to': '2026-11-29T12:00:00'}).status_code == 422


def test_frozen_clock(demo):
    jump(demo, '12:00', speed=0)
    time.sleep(0.1)
    assert demo.get('/demo/clock').json()['now'].startswith(f'{DAY}T12:00:00')


def test_outing_runs_on_demo_time_without_explicit_at(demo):
    configure(demo)
    jump(demo, '11:40', speed=0)
    created = demo.post('/patients/p/outings', json=outing_body()).json()
    assert created['phase'] == 'upcoming' or created['zone_open'] is True
    jump(demo, '12:05', speed=0)
    listed = demo.get('/patients/p/outings').json()['outings'][0]
    assert listed['phase'] in ('starting', 'at_destination') and listed['zone_open']
    # a companion tap with no 'at' is stamped with demo time, not wall-clock time
    assert demo.post(f"/checkin/{created['companion_token']}", json={'action': 'depart'}).status_code == 200
    jump(demo, '12:20', speed=0)
    after = demo.get('/patients/p/outings').json()['outings'][0]
    assert after['travel_active'] is True
    jump(demo, '12:50', speed=0)
    assert demo.get('/patients/p/outings').json()['outings'][0]['phase'] in ('at_destination', 'not_arrived')


def test_reset_clears_readings_alerts_and_outings_but_keeps_zones(demo):
    configure(demo)
    demo.post('/patients/p/outings', json=outing_body())
    demo.post('/locations', json=dict(patient_id='p', latitude=.002, longitude=0, timestamp=NOON, accuracy_m=8, scenario='normal'))
    demo.post('/locations', json=dict(patient_id='p', latitude=.002, longitude=0, timestamp=f'{DAY}T12:00:05Z', accuracy_m=8, scenario='normal'))
    assert demo.get('/patients/p/history').json()
    jump(demo, '13:00', speed=20)
    snap = demo.post('/demo/reset', json={'patient_id': 'p'}).json()
    assert snap['speed'] == 1
    assert demo.get('/patients/p/history').json() == []
    assert demo.get('/patients/p/alerts').json() == []
    assert demo.get('/patients/p/outings').json()['outings'] == []
    assert demo.get('/patients/p/safe-zones').json()['zones']


def test_reset_can_keep_outings(demo):
    created = demo.post('/patients/p/outings', json=outing_body()).json()
    demo.post(f"/checkin/{created['companion_token']}", json={'action': 'depart', 'at': NOON})
    demo.post('/demo/reset', json={'patient_id': 'p', 'keep_outings': True})
    kept = demo.get('/patients/p/outings', params={'at': NOON}).json()['outings']
    assert len(kept) == 1 and kept[0]['travel_active'] is False
