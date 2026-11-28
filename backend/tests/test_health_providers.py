from datetime import datetime, timezone
from pathlib import Path

import pytest

from backend.health_providers import GARMIN_EXPORT_LABEL, GarminProvider, SampleProvider, load_provider, public_view, week
from backend.health_sample import LABEL

NOW = datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc)
FIXTURE = Path(__file__).resolve().parent / 'fixtures' / 'garmin_export.json'


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for name in ('SAFEZONE_HEALTH_PROVIDER', 'GARMIN_API_KEY', 'GARMIN_CLIENT_ID',
                 'GARMIN_CLIENT_SECRET', 'GARMIN_ACCESS_TOKEN', 'GARMIN_EXPORT_PATH',
                 'GARMIN_EXPORT_PATIENT_ID'):
        monkeypatch.delenv(name, raising=False)


def test_default_is_sample_and_keeps_the_sample_label():
    provider = load_provider()
    assert isinstance(provider, SampleProvider)
    data = week('p', NOW)
    assert data['sample'] is True
    assert data['label'] == LABEL == 'Sample data, not from a real device'
    assert data['provider']['requested'] == 'sample'
    assert data['provider']['active'] == {'id': 'sample', 'status': 'sample', 'fallback': False}
    assert data['provider']['garmin']['status'] == 'unconfigured'


def test_garmin_without_credentials_falls_back_to_sample(monkeypatch):
    monkeypatch.setenv('SAFEZONE_HEALTH_PROVIDER', 'garmin')
    provider = load_provider()
    assert isinstance(provider, SampleProvider)
    data = week('p', NOW)
    assert data['sample'] is True
    assert data['label'] == LABEL
    assert data['provider']['requested'] == 'garmin'
    assert data['provider']['active']['fallback'] is True
    assert data['provider']['garmin']['status'] == 'unconfigured'


def test_garmin_api_key_alone_is_not_live(monkeypatch):
    monkeypatch.setenv('SAFEZONE_HEALTH_PROVIDER', 'garmin')
    monkeypatch.setenv('GARMIN_API_KEY', 'not-a-real-key-for-tests')
    garmin = GarminProvider()
    assert garmin.api_key_present() is True
    assert garmin.status() == 'unconfigured'
    assert garmin.oauth_configured() is False
    data = week('p', NOW)
    assert data['label'] == LABEL
    assert data['provider']['active']['fallback'] is True


def test_invalid_export_falls_back_to_sample(monkeypatch, tmp_path):
    bad = tmp_path / 'bad.json'
    bad.write_text('{not json')
    monkeypatch.setenv('SAFEZONE_HEALTH_PROVIDER', 'garmin')
    monkeypatch.setenv('GARMIN_EXPORT_PATH', str(bad))
    data = week('p', NOW)
    assert data['label'] == LABEL
    assert public_view()['garmin']['status'] == 'unconfigured'
    monkeypatch.setenv('GARMIN_EXPORT_PATH', str(tmp_path / 'missing.json'))
    assert GarminProvider().status() == 'unconfigured'


def test_valid_export_is_live_and_does_not_use_the_sample_label(monkeypatch):
    monkeypatch.setenv('SAFEZONE_HEALTH_PROVIDER', 'garmin')
    monkeypatch.setenv('GARMIN_EXPORT_PATH', str(FIXTURE))
    monkeypatch.setenv('GARMIN_EXPORT_PATIENT_ID', 'p')  # the export belongs to one patient
    provider = load_provider()
    assert isinstance(provider, GarminProvider)
    assert provider.status() == 'live'
    data = week('p', NOW)
    assert data['sample'] is False
    assert data['label'] == GARMIN_EXPORT_LABEL
    assert data['label'] != LABEL
    assert data['days'][0]['resting_hr'] == 60
    assert data['provider']['active'] == {'id': 'garmin', 'status': 'live', 'fallback': False}
    assert data['provider']['garmin']['status'] == 'live'


def test_official_health_api_seam_stays_on_garmin_origin():
    garmin = GarminProvider()
    with pytest.raises(ValueError):
        garmin.official_get('https://example.com/')
    with pytest.raises(ValueError):
        garmin.official_get('../secret')


def test_garmin_export_only_serves_its_own_patient(monkeypatch):
    """R2-N4: one person's export must not show up as every patient's data."""
    monkeypatch.setenv('SAFEZONE_HEALTH_PROVIDER', 'garmin')
    monkeypatch.setenv('GARMIN_EXPORT_PATH', str(FIXTURE))
    mine = week('patient_001', NOW)  # default export patient
    assert mine['sample'] is False and mine['label'] == GARMIN_EXPORT_LABEL
    other = week('someone_else', NOW)
    assert other['sample'] is True and other['label'] == LABEL
    assert other['provider']['active']['id'] == 'sample' and other['provider']['active']['fallback'] is True
    monkeypatch.setenv('GARMIN_EXPORT_PATIENT_ID', 'someone_else')
    assert week('someone_else', NOW)['sample'] is False
    assert week('patient_001', NOW)['sample'] is True
