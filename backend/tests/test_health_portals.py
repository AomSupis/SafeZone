"""Health connection portals: a demo switch that serves sample data, labelled honestly, with no network at all."""
import socket
import urllib.request
from pathlib import Path

import pytest

from backend.health_providers import GARMIN_EXPORT_LABEL
from backend.health_sample import LABEL
from backend.tests.test_api import client  # noqa: F401  (fixture)
from backend.tests.test_demo import demo  # noqa: F401  (fixture)

P = 'p'
PORTALS = f'/patients/{P}/health/portals'
FIXTURE = Path(__file__).resolve().parent / 'fixtures' / 'garmin_export.json'


@pytest.fixture(autouse=True)
def _offline(monkeypatch):
    for name in ('SAFEZONE_HEALTH_PROVIDER', 'GARMIN_API_KEY', 'GARMIN_CLIENT_ID', 'GARMIN_CLIENT_SECRET',
                 'GARMIN_ACCESS_TOKEN', 'GARMIN_EXPORT_PATH', 'GARMIN_EXPORT_PATIENT_ID'):
        monkeypatch.delenv(name, raising=False)

    def refuse(*args, **kwargs):
        raise AssertionError('no network in health portal tests')
    monkeypatch.setattr(urllib.request, 'urlopen', refuse)
    monkeypatch.setattr(socket, 'create_connection', refuse)
    monkeypatch.setattr(socket.socket, 'connect', refuse)
    from backend import health_providers
    monkeypatch.setattr(health_providers, 'urlopen', refuse)


def states(body):
    return {p['id']: p['state'] for p in body['portals']}


def assert_honest(body):
    assert body['source'] == 'sample' and body['demo'] is True and body['label'] == LABEL
    for portal in body['portals']:
        text = ' '.join(str(v) for v in portal.values()).lower()
        assert 'official' not in text and 'live' not in text and 'roadmap' not in text, portal
        if portal['source'] == 'sample':
            assert portal['demo'] is True and portal['label'] == 'Sample data, not from a real device'


def test_default_is_all_disconnected_and_labelled_sample(client):  # noqa: F811
    response = client.get(PORTALS)
    assert response.status_code == 200
    body = response.json()
    assert [p['id'] for p in body['portals']] == ['garmin', 'whoop', 'apple_watch']
    assert states(body) == {'garmin': 'disconnected', 'whoop': 'disconnected', 'apple_watch': 'disconnected'}
    assert all(p['connected_at'] is None and p['switchable'] is True for p in body['portals'])
    assert body['writable'] is False
    assert_honest(body)


def test_writes_are_404_without_demo_mode(client):  # noqa: F811
    for action in ('connect', 'disconnect'):
        response = client.post(f'{PORTALS}/whoop/{action}')
        assert response.status_code == 404
        assert 'SAFEZONE_DEMO=1' in response.json()['detail']
    assert states(client.get(PORTALS).json())['whoop'] == 'disconnected'


def test_connect_and_disconnect_are_idempotent(demo):  # noqa: F811
    assert demo.get(PORTALS).json()['writable'] is True
    first = demo.post(f'{PORTALS}/whoop/connect')
    assert first.status_code == 200
    body = first.json()
    assert states(body) == {'garmin': 'disconnected', 'whoop': 'connected', 'apple_watch': 'disconnected'}
    whoop = next(p for p in body['portals'] if p['id'] == 'whoop')
    assert whoop['connected_at'] and whoop['source'] == 'sample' and whoop['label'] == LABEL
    assert_honest(body)

    again = demo.post(f'{PORTALS}/whoop/connect').json()
    assert again == body, 'a second connect changes nothing, including connected_at'
    assert demo.get(PORTALS).json() == body

    for provider in ('garmin', 'apple_watch'):
        assert demo.post(f'{PORTALS}/{provider}/connect').status_code == 200
    assert set(states(demo.get(PORTALS).json()).values()) == {'connected'}

    off = demo.post(f'{PORTALS}/whoop/disconnect').json()
    assert states(off)['whoop'] == 'disconnected'
    assert next(p for p in off['portals'] if p['id'] == 'whoop')['connected_at'] is None
    assert demo.post(f'{PORTALS}/whoop/disconnect').json() == off
    assert demo.post(f'{PORTALS}/whoop/connect').status_code == 200
    assert_honest(demo.get(PORTALS).json())


def test_portals_are_per_patient(demo):  # noqa: F811
    assert demo.post(f'{PORTALS}/apple_watch/connect').status_code == 200
    other = demo.get('/patients/someone_else/health/portals').json()
    assert set(states(other).values()) == {'disconnected'}


def test_demo_reset_leaves_the_health_portals_alone(demo):  # noqa: F811
    """Junyi's rule: /demo/reset clears readings, alerts and outings, never the connected / disconnected portals."""
    assert demo.post(f'{PORTALS}/whoop/connect').status_code == 200
    assert demo.post(f'{PORTALS}/apple_watch/connect').status_code == 200
    before = demo.get(PORTALS).json()
    for body in ({'patient_id': P}, {'patient_id': P, 'keep_outings': True, 'reset_clock': True}):
        assert demo.post('/demo/reset', json=body).status_code == 200
        after = demo.get(PORTALS).json()
        assert after['portals'] == before['portals']
        assert states(after) == {'garmin': 'disconnected', 'whoop': 'connected', 'apple_watch': 'connected'}


def test_unknown_provider_is_404_and_bad_patient_is_422(demo):  # noqa: F811
    for provider in ('fitbit', 'line', 'GARMIN'):
        assert demo.post(f'{PORTALS}/{provider}/connect').status_code == 404
    assert demo.post('/patients/bad id!/health/portals/whoop/connect').status_code == 422
    assert demo.get('/patients/bad id!/health/portals').status_code == 422


def test_connecting_does_not_change_the_sample_week(demo):  # noqa: F811
    before = demo.get(f'/patients/{P}/health/sample').json()
    demo.post(f'{PORTALS}/garmin/connect')
    after = demo.get(f'/patients/{P}/health/sample').json()
    assert after == before
    assert after['sample'] is True and after['label'] == LABEL


def test_a_real_garmin_export_stays_an_export_not_an_official_link(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_HEALTH_PROVIDER', 'garmin')
    monkeypatch.setenv('GARMIN_EXPORT_PATH', str(FIXTURE))
    monkeypatch.setenv('GARMIN_EXPORT_PATIENT_ID', P)
    body = demo.get(PORTALS).json()
    garmin = next(p for p in body['portals'] if p['id'] == 'garmin')
    assert garmin == {'id': 'garmin', 'name': 'Garmin', 'state': 'connected', 'connected_at': None,
                      'source': 'export', 'demo': False, 'label': GARMIN_EXPORT_LABEL, 'switchable': False}
    assert 'official' not in GARMIN_EXPORT_LABEL.lower()
    # The demo switch does not turn the export off, and the export's sample-week path is untouched.
    demo.post(f'{PORTALS}/garmin/disconnect')
    assert states(demo.get(PORTALS).json())['garmin'] == 'connected'
    assert demo.get(f'/patients/{P}/health/sample').json()['label'] == GARMIN_EXPORT_LABEL
    # Another patient is not covered by that export, so it keeps the sample switch.
    other = demo.get('/patients/other/health/portals').json()
    assert next(p for p in other['portals'] if p['id'] == 'garmin')['source'] == 'sample'
    assert_honest(body)
