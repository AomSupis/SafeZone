"""Health data providers for the Health tab.

SAFEZONE_HEALTH_PROVIDER=sample|garmin (default sample). If Garmin is requested but
credentials are missing or invalid, the sample provider is used and the label stays
'Sample data, not from a real device'.

Garmin seams (official routes only; no unofficial Connect scraping):
- OAuth / Health API: GARMIN_CLIENT_ID, GARMIN_CLIENT_SECRET, GARMIN_ACCESS_TOKEN,
  and optionally GARMIN_API_KEY (sent in headers, never in the URL). A lone API key
  is not enough to read a user's heart rate.
- Personal data export: GARMIN_EXPORT_PATH to a JSON file (see docs/HEALTH.md).
  The provider is 'live' only when that file is present and valid.
"""
from __future__ import annotations

import json
import os
from datetime import datetime
from pathlib import Path
from typing import Any, Literal, Protocol
from urllib.parse import urljoin
from urllib.request import Request, urlopen

if __package__:
    from .health_sample import LABEL, SOURCES, THRESHOLDS_NOTE
    from .health_sample import sample as sample_week
else:
    from health_sample import LABEL, SOURCES, THRESHOLDS_NOTE
    from health_sample import sample as sample_week

Requested = Literal['sample', 'garmin']
ProviderId = Literal['sample', 'garmin']
ProviderStatus = Literal['live', 'sample', 'unconfigured']

GARMIN_HEALTH_API = 'https://apis.garmin.com/wellness-api/rest/'
GARMIN_EXPORT_LABEL = 'From a Garmin personal data export'


class HealthProvider(Protocol):
    id: ProviderId
    name: str

    def status(self) -> ProviderStatus: ...
    def week(self, patient_id: str, now: datetime) -> dict[str, Any]: ...


def requested_provider() -> Requested:
    raw = os.environ.get('SAFEZONE_HEALTH_PROVIDER', 'sample').strip().lower()
    return 'garmin' if raw == 'garmin' else 'sample'


def _env(name: str) -> str:
    return os.environ.get(name, '').strip()


DEFAULT_EXPORT_PATIENT_ID = 'patient_001'


def export_patient_id() -> str:
    """The one patient a Garmin export belongs to. Every other patient keeps sample data."""
    return _env('GARMIN_EXPORT_PATIENT_ID') or DEFAULT_EXPORT_PATIENT_ID


class SampleProvider:
    id: ProviderId = 'sample'
    name = 'Sample'

    def status(self) -> ProviderStatus:
        return 'sample'

    def week(self, patient_id: str, now: datetime) -> dict[str, Any]:
        data: dict[str, Any] = sample_week(patient_id, now)
        return data


class GarminProvider:
    """Official Health API + personal-data export seams. Reads GARMIN_API_KEY from env, never logs it."""

    id: ProviderId = 'garmin'
    name = 'Garmin'

    def api_key_present(self) -> bool:
        return bool(_env('GARMIN_API_KEY'))

    def oauth_configured(self) -> bool:
        """A user access token is what the official Health API needs, plus a program client id/secret."""
        return bool(_env('GARMIN_ACCESS_TOKEN') and _env('GARMIN_CLIENT_ID') and _env('GARMIN_CLIENT_SECRET'))

    def export_path(self) -> Path | None:
        raw = _env('GARMIN_EXPORT_PATH')
        return Path(raw) if raw else None

    def export_days(self) -> list[dict[str, Any]] | None:
        path = self.export_path()
        if path is None or not path.is_file():
            return None
        try:
            data = json.loads(path.read_text())
        except (OSError, json.JSONDecodeError, UnicodeError):
            return None
        days = data.get('days') if isinstance(data, dict) else None
        if not isinstance(days, list) or len(days) < 1:
            return None
        parsed: list[dict[str, Any]] = []
        for row in days:
            if not isinstance(row, dict) or 'date' not in row:
                return None
            try:
                parsed.append({
                    'date': str(row['date']),
                    'steps': int(row.get('steps', 0)),
                    'resting_hr': int(row.get('resting_hr', 0)),
                    'sleep_h': float(row.get('sleep_h', 0)),
                    'hrv_ms': int(row.get('hrv_ms', 0)),
                })
            except (TypeError, ValueError):
                return None
        return parsed

    def status(self) -> Literal['live', 'unconfigured']:
        return 'live' if self.export_days() is not None else 'unconfigured'

    def week(self, patient_id: str, now: datetime) -> dict[str, Any]:
        days = self.export_days()
        if days is None:
            raise RuntimeError('Garmin export is not available')
        sources = list(SOURCES) + [{'id': 'garmin', 'name': 'Garmin', 'status': 'live'}]
        return {
            'patient_id': patient_id, 'sample': False, 'label': GARMIN_EXPORT_LABEL,
            'sources': sources, 'metrics': [
                {'key': 'steps', 'unit': 'steps'}, {'key': 'resting_hr', 'unit': 'bpm'},
                {'key': 'sleep_h', 'unit': 'hours'}, {'key': 'hrv_ms', 'unit': 'ms'},
            ],
            'days': days[-7:], 'thresholds_note': THRESHOLDS_NOTE,
        }

    def official_headers(self) -> dict[str, str]:
        """Headers for official Garmin Health API calls. Secrets stay in headers, never in the URL."""
        headers: dict[str, str] = {'Accept': 'application/json'}
        token = _env('GARMIN_ACCESS_TOKEN')
        if token:
            headers['Authorization'] = 'Bearer ' + token
        elif self.api_key_present():
            headers['Authorization'] = 'Bearer ' + _env('GARMIN_API_KEY')
        return headers

    def official_get(self, path: str, timeout: float = 10.0) -> tuple[int, bytes]:
        """GET an official Health API path under apis.garmin.com. Returns (status, body)."""
        if '..' in path or path.startswith(('http://', 'https://')):
            raise ValueError('path must be a relative official Health API path')
        url = urljoin(GARMIN_HEALTH_API, path.lstrip('/'))
        if not url.startswith(GARMIN_HEALTH_API):
            raise ValueError('refusing to leave the official Health API origin')
        request = Request(url, headers=self.official_headers(), method='GET')
        with urlopen(request, timeout=timeout) as response:  # noqa: S310 - origin is pinned above
            return response.status, response.read()


def load_provider(patient_id: str | None = None) -> HealthProvider:
    """Select the provider. Garmin with missing or invalid credentials falls back to sample.

    A Garmin export is one person's data, so it is only used for GARMIN_EXPORT_PATIENT_ID
    (default patient_001). Pass patient_id to apply that scope; None means "the export's patient".
    """
    if requested_provider() == 'garmin':
        garmin = GarminProvider()
        if garmin.status() == 'live' and (patient_id is None or patient_id == export_patient_id()):
            return garmin
        return SampleProvider()
    return SampleProvider()


def public_view(patient_id: str | None = None) -> dict[str, Any]:
    requested = requested_provider()
    active = load_provider(patient_id)
    garmin = GarminProvider()
    return {
        'requested': requested,
        'active': {'id': active.id, 'status': active.status(), 'fallback': requested == 'garmin' and active.id == 'sample'},
        'garmin': {'status': garmin.status()},
    }


def week(patient_id: str, now: datetime) -> dict[str, Any]:
    data = load_provider(patient_id).week(patient_id, now)
    data['provider'] = public_view(patient_id)
    # Fallback must keep the sample label, even if Garmin was requested.
    if data['provider']['active']['fallback']:
        data['sample'] = True
        data['label'] = LABEL
    return data
