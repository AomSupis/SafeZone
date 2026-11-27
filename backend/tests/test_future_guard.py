"""B1 guard (Lucas owns B1; done on this branch because the alert ladder needs it). Review finding B1 in review.md."""
from datetime import timedelta

from backend.clock import clock
from backend.tests.test_api import client, configure  # noqa: F401


def walk(c, t):
    for sec, lat in ((0, 0), (1, .002)):
        assert c.post('/locations', json={'patient_id': 'p', 'latitude': lat, 'longitude': 0,
                      'timestamp': (t + timedelta(seconds=sec)).isoformat(), 'accuracy_m': 8}).status_code == 201


def test_future_guard(client):
    now = clock.now()
    r = client.post('/locations', json={'patient_id': 'p', 'latitude': 0, 'longitude': 0,
                    'timestamp': (now + timedelta(days=1)).isoformat(), 'accuracy_m': 8})
    assert r.status_code == 422 and r.json()['detail'] == 'timestamp is more than 5 minutes in the future'
    assert client.get('/patients/p/history').json() == []
    configure(client)
    walk(client, now - timedelta(minutes=2))
    assert len(client.get('/patients/p/alerts').json()) == 1


def test_up_to_five_minutes_ahead_is_still_accepted(client):
    ok = client.post('/locations', json={'patient_id': 'p', 'latitude': 0, 'longitude': 0,
                     'timestamp': (clock.now() + timedelta(minutes=4)).isoformat(), 'accuracy_m': 8})
    assert ok.status_code == 201
