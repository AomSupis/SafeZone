import importlib
import sys
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('GPS_DB_PATH', str(tmp_path / 'test.db'))
    sys.modules.pop('backend.main', None)
    module = importlib.import_module('backend.main')
    with TestClient(module.app) as client:
        yield client


def configure(client, patient='p'):
    return client.put(f'/patients/{patient}/safe-zones', json={'zones': [
        {'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}
    ]})


def send(client, second, lat=0, accuracy=8, patient='p'):
    response = client.post('/locations', json=dict(patient_id=patient, latitude=lat,
        longitude=0, timestamp=f'2026-11-22T12:00:{second:02d}Z', accuracy_m=accuracy, scenario='normal'))
    assert response.status_code == 201
    assert response.json()['status'] == 'stored'
    return response.json()['id']


def risk(client):
    return client.get('/patients/p/risk').json()


def test_unknown_and_patient_isolation(client):
    assert client.get('/patients/p/risk').status_code == 404
    assert client.get('/patients/p/risk/history').json() == []
    configure(client, 'other')
    send(client, 0)
    assert risk(client)['geofence_state'] == 'unconfigured'
    assert client.get('/patients/p/safe-zones').json()['zones'] == []
    assert client.get('/patients/other/history').json() == []


def test_crossings_uncertainty_and_history(client):
    assert configure(client).status_code == 200
    location_id = send(client, 0)
    assert risk(client)['location_id'] == location_id
    assert risk(client)['risk_level'] == 'LOW'
    send(client, 1, .0009, 15)
    assert risk(client)['crossing'] is None
    send(client, 2, .002)
    assert risk(client)['crossing'] == 'exit'
    send(client, 3, .002)
    assert risk(client)['crossing'] is None
    send(client, 4)
    assert risk(client)['crossing'] == 'entry'
    assert len(client.get('/patients/p/risk/history').json()) == 5
    assert len(client.get('/patients/p/history').json()) == 5
    assert client.get('/patients/p/location').json()['id'] == risk(client)['location_id']


def test_config_change_and_removal(client):
    configure(client)
    send(client, 0)
    old = risk(client)['configuration_revision']
    configure(client)
    send(client, 1, .002)
    assert risk(client)['configuration_revision'] != old
    assert risk(client)['crossing'] is None
    client.put('/patients/p/safe-zones', json={'zones': []})
    send(client, 2)
    assert risk(client)['risk_level'] == 'UNKNOWN'
    assert client.get('/patients/p/risk/history').json()[0]['zones']


def test_late_and_duplicate_readings_do_not_reset_baseline(client):
    configure(client)
    send(client, 2)
    send(client, 1, .002)
    send(client, 2, .002)
    send(client, 3, .0009, 15)
    send(client, 4, .002)
    assert risk(client)['crossing'] == 'exit'
    history = client.get('/patients/p/risk/history').json()
    assert sum(item['out_of_order'] for item in history) == 2
    assert all(item['crossing'] is None for item in history if item['out_of_order'])


@pytest.mark.parametrize('zone', [
    {'name': 'Bad', 'latitude': 91, 'longitude': 0, 'radius_m': 100},
    {'name': 'Bad', 'latitude': 0, 'longitude': 0, 'radius_m': 0},
    {'name': '', 'latitude': 0, 'longitude': 0, 'radius_m': 10},
])
def test_invalid_zone(client, zone):
    assert client.put('/patients/p/safe-zones', json={'zones': [zone]}).status_code == 422


def test_validation_and_cors(client):
    assert client.get('/patients/p/risk/history?limit=0').status_code == 422
    assert client.put('/patients/bad%20id/safe-zones', json={'zones': []}).status_code == 422
    assert client.post('/locations', json=dict(patient_id='p', latitude=0, longitude=0,
        timestamp='2026-11-22T12:00:00', accuracy_m=8)).status_code == 422
    response = client.options('/patients/p/safe-zones', headers={
        'Origin': 'http://localhost:3000', 'Access-Control-Request-Method': 'PUT'})
    assert response.status_code == 200
    assert 'PUT' in response.headers['access-control-allow-methods']


def test_atomic_ingestion(client, monkeypatch):
    module = sys.modules['backend.main']
    def fail(*args):
        raise RuntimeError('inference failed')
    monkeypatch.setattr(module, 'assess', fail)
    with pytest.raises(RuntimeError):
        send(client, 0)
    assert client.get('/patients/p/history').json() == []


def test_persistence_and_time_order(client):
    configure(client)
    send(client, 5, .002)
    latest_id = send(client, 6)
    send(client, 1, .002)
    assert client.get('/patients/p/location').json()['id'] == latest_id
    assert client.get('/patients/p/history').json()[-1]['id'] == latest_id
    module = importlib.reload(sys.modules['backend.main'])
    with TestClient(module.app) as restarted:
        assert risk(restarted)['location_id'] == latest_id
        assert restarted.get('/patients/p/safe-zones').json()['zones'][0]['name'] == 'Home'


def alerts(client, patient='p'):
    return client.get(f'/patients/{patient}/alerts').json()


def test_alert_lifecycle_and_duplicate_suppression(client):
    configure(client)
    send(client, 0)
    send(client, 1, .002)
    first = alerts(client)[0]
    assert first['acknowledged_at'] is None
    assert first['location_id'] == risk(client)['location_id']
    send(client, 2, .002)
    send(client, 3, .0009, 15)
    send(client, 4, .002)
    assert len(alerts(client)) == 1
    endpoint = f"/patients/p/alerts/{first['id']}/acknowledge"
    acknowledged = client.post(endpoint).json()
    assert acknowledged['acknowledged_at']
    assert client.post(endpoint).json() == acknowledged
    send(client, 5, .002)
    assert len(alerts(client)) == 1
    send(client, 6)
    assert alerts(client)[0]['acknowledged_at']
    send(client, 7, .002)
    assert len(alerts(client)) == 2
    assert alerts(client)[0]['acknowledged_at'] is None
    assert alerts(client)[1] == acknowledged
    module = importlib.reload(sys.modules['backend.main'])
    with TestClient(module.app) as restarted:
        assert alerts(restarted) == alerts(client)


def test_alert_isolation_validation_and_pending_order(client):
    configure(client)
    send(client, 0)
    send(client, 1, .002)
    first = alerts(client)[0]
    send(client, 2)
    send(client, 3, .002)
    second = alerts(client)[0]
    assert alerts(client, 'other') == []
    assert client.post(f"/patients/other/alerts/{first['id']}/acknowledge").status_code == 404
    assert client.post('/patients/p/alerts/99999/acknowledge').status_code == 404
    assert client.get('/patients/p/alerts?limit=0').status_code == 422
    assert client.get('/patients/p/alerts?limit=2001').status_code == 422
    client.post(f"/patients/p/alerts/{second['id']}/acknowledge")
    assert client.get('/patients/p/alerts?limit=1').json()[0]['id'] == first['id']


def test_no_alert_for_initial_outside_late_or_config_change(client):
    configure(client)
    send(client, 0, .002)
    assert alerts(client) == []
    send(client, 2)
    send(client, 1, .002)
    send(client, 2, .002)
    assert alerts(client) == []
    configure(client)
    send(client, 3, .002)
    assert alerts(client) == []


def test_alert_failure_rolls_back_observation_and_risk(client):
    configure(client)
    send(client, 0)
    module = sys.modules['backend.main']
    with module.database() as db:
        db.execute("""CREATE TRIGGER fail_alert BEFORE INSERT ON alerts
            BEGIN SELECT RAISE(ABORT, 'test failure'); END""")
        db.commit()
    import sqlite3
    with pytest.raises(sqlite3.IntegrityError):
        send(client, 1, .002)
    assert len(client.get('/patients/p/history').json()) == 1
    assert len(client.get('/patients/p/risk/history').json()) == 1
    assert alerts(client) == []
