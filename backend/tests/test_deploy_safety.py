import importlib
import sys

import pytest
from fastapi.testclient import TestClient

from backend.clock import clock
from backend.tests.test_api import client  # noqa: F401


@pytest.fixture
def load_app(monkeypatch, tmp_path):
    import backend
    original = sys.modules.get('backend.main')  # None when this file runs on its own
    monkeypatch.setenv('GPS_DB_PATH', str(tmp_path / 'cors.db'))

    def load(origins):
        if origins is None:
            monkeypatch.delenv('SAFEZONE_CORS_ORIGINS', raising=False)
        else:
            monkeypatch.setenv('SAFEZONE_CORS_ORIGINS', origins)
        sys.modules.pop('backend.main', None)
        return importlib.import_module('backend.main').app

    yield load
    if original is None:
        sys.modules.pop('backend.main', None)
    else:
        sys.modules['backend.main'] = original
        backend.main = original


def preflight(client, origin):
    return client.options('/health', headers={
        'Origin': origin, 'Access-Control-Request-Method': 'GET',
    }).headers.get('access-control-allow-origin')


@pytest.mark.parametrize('origins', [None, '', ' , '])
def test_default_origins(load_app, origins):
    with TestClient(load_app(origins)) as app_client:
        assert preflight(app_client, 'http://localhost:3000') == 'http://localhost:3000'
        assert preflight(app_client, 'http://127.0.0.1:3000') == 'http://127.0.0.1:3000'
        assert preflight(app_client, 'https://evil.example') is None


def test_environment_origins(load_app):
    with TestClient(load_app('https://a.vercel.app, http://localhost:3001/')) as app_client:
        assert preflight(app_client, 'https://a.vercel.app') == 'https://a.vercel.app'
        assert preflight(app_client, 'http://localhost:3001') == 'http://localhost:3001'
        assert preflight(app_client, 'http://localhost:3000') is None


@pytest.mark.parametrize('origins', ['*', 'https://a.example,*', 'https://*.example'])
def test_wildcard_origins_rejected(load_app, origins):
    with pytest.raises(RuntimeError, match='[Ww]ildcard origins are not allowed'):
        load_app(origins)


def test_contacts_demo_gate_and_validation_order(client):
    clock.enabled = False
    try:
        detail = {'detail': 'Contacts are only served when the API runs with SAFEZONE_DEMO=1.'}
        assert client.get('/patients/p/contacts').json() == detail
        assert client.get('/patients/p/contacts').status_code == 404
        response = client.put('/patients/bad%20id/contacts', json={'contacts': 'invalid'})
        assert response.status_code == 404 and response.json() == detail
        clock.enabled = True
        assert client.put('/patients/p/contacts', json={'contacts': []}).status_code == 200
        assert client.get('/patients/p/contacts').status_code == 200
    finally:
        clock.enabled = False


def test_demo_controls_and_health(client):
    clock.enabled = False
    try:
        assert client.get('/health').json() == {'status': 'ok', 'mode': 'demo-only', 'demo': False}
        assert client.post('/demo/reset', json={}).status_code == 404
        assert client.post('/demo/clock', json={}).status_code == 404
        assert client.get('/demo/clock').status_code == 200
        clock.enabled = True
        assert client.get('/health').json() == {'status': 'ok', 'mode': 'demo-only', 'demo': True}
    finally:
        clock.enabled = False
