"""Care services (hospital transport, check-up booking): provider stubs, 'coming soon', no network, demo-only writes."""
import socket
import urllib.request

import pytest

from backend.care_services import PROVIDERS, StubProvider
from backend.tests.test_api import client  # noqa: F401
from backend.tests.test_demo import demo  # noqa: F401

P = 'p'


@pytest.fixture(autouse=True)
def _offline(monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError('care services must not make network calls')
    monkeypatch.setattr(urllib.request, 'urlopen', refuse)
    monkeypatch.setattr(socket, 'create_connection', refuse)


def test_list_shows_both_services_as_coming_soon(client):  # noqa: F811
    body = client.get(f'/patients/{P}/care-services').json()
    assert [s['id'] for s in body['services']] == ['hospital_transport', 'checkup_booking']
    assert all(s['state'] == 'coming_soon' for s in body['services'])
    assert body['demo'] is True and 'Coming soon' in body['label'] and body['writable'] is False


def test_request_is_demo_only_and_books_nothing(client, demo):  # noqa: F811
    from backend.clock import clock
    clock.enabled = False
    try:
        assert client.post(f'/patients/{P}/care-services/hospital_transport/request').status_code == 404
    finally:
        clock.enabled = True
    for sid in PROVIDERS:
        r = demo.post(f'/patients/{P}/care-services/{sid}/request')
        assert r.status_code == 200
        assert r.json()['status'] == 'coming_soon' and r.json()['sent'] is False and r.json()['demo'] is True
    assert demo.post(f'/patients/{P}/care-services/taxi/request').status_code == 404
    assert demo.get('/patients/bad id!/care-services').status_code in (404, 422)


def test_every_provider_follows_the_interface():
    for sid, provider in PROVIDERS.items():
        assert isinstance(provider, StubProvider)
        info = provider.info()
        assert info.id == sid and info.state == 'coming_soon' and info.name and info.description
        assert provider.request('p')['sent'] is False
