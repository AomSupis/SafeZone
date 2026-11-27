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
