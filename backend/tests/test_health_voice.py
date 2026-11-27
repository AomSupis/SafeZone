from backend.tests.test_api import client  # noqa: F401


def test_health_sample(client):
    data = client.get('/patients/p/health/sample').json()
    assert data == client.get('/patients/p/health/sample').json()
    assert data['sample'] is True and len(data['days']) == 7
    assert all(s['status'] == 'roadmap' for s in data['sources'])
    assert [m['key'] for m in data['metrics']] == ['steps', 'resting_hr', 'sleep_h', 'hrv_ms']
    for d in data['days']:
        assert 1500 <= d['steps'] <= 7000 and 58 <= d['resting_hr'] <= 78
        assert 5 <= d['sleep_h'] <= 8.5 and 20 <= d['hrv_ms'] <= 55
    assert client.get('/patients/bad%20id/health/sample').status_code == 422


def test_voice_seam(client):
    body = {'recorded_at': '2026-11-22T12:00:00Z', 'duration_s': 10, 'language': 'en', 'transcript': 'hello', 'summary': 'well'}
    r = client.post('/patients/p/checkins/voice', json=body)
    assert r.status_code == 501
    assert r.json()['detail'] == 'Voice check-in is not built yet (owned by Lucas). This is the agreed request shape.'
    body['recorded_at'] = '2026-11-22T12:00:00'
    assert client.post('/patients/p/checkins/voice', json=body).status_code == 422


def _post(client, at, lat, scenario='normal', patient='p'):
    r = client.post('/locations', json=dict(patient_id=patient, latitude=lat, longitude=0, timestamp=at.isoformat(),
                                            accuracy_m=5, scenario=scenario))
    assert r.status_code == 201


def test_health_live_rises_when_she_leaves_the_zone_and_never_opens_an_incident(client):
    from datetime import datetime, timedelta, timezone
    calm = client.get('/patients/p/health/live').json()
    assert calm['sample'] is True and calm['label'] == 'Sample data, not from a real device'
    assert calm['activity'] == 'resting' and calm['heart_rate']['above_threshold'] is False
    assert calm['heart_rate']['resting_bpm'] == client.get('/patients/p/health/sample').json()['days'][-1]['resting_hr']
    client.put('/patients/p/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
    now = datetime.now(timezone.utc)
    _post(client, now - timedelta(seconds=400), 0)
    for i in range(4):  # slips out: about 330 m north, outside the zone, no outing pause
        _post(client, now - timedelta(seconds=300 - i * 10), 0.003 + i * 0.0001)
    opened = [i['id'] for i in client.get('/patients/p/incidents').json()]
    live = client.get('/patients/p/health/live').json()
    assert live['activity'] == 'wandering'
    assert live['heart_rate']['bpm'] > live['heart_rate']['threshold_bpm'] == 110
    assert live['heart_rate']['above_threshold'] is True
    for _ in range(3):
        client.get('/patients/p/health/live')
    assert [i['id'] for i in client.get('/patients/p/incidents').json()] == opened  # the HR warning adds nothing to the ladder


def test_health_live_wandering_scenario_without_zones_opens_nothing(client):
    from datetime import datetime, timedelta, timezone
    now = datetime.now(timezone.utc)
    for i in range(3):
        _post(client, now - timedelta(seconds=250 - i * 10), 0, scenario='wandering', patient='q')
    live = client.get('/patients/q/health/live').json()
    assert live['activity'] == 'wandering' and live['heart_rate']['above_threshold'] is True
    assert client.get('/patients/q/incidents').json() == []
    assert client.get('/patients/bad%20id/health/live').status_code == 422
