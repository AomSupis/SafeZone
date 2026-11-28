"""Health connection portals: a per-patient connected / not-connected flag for Garmin, Whoop and Apple Watch.

GET  /patients/{patient_id}/health/portals
POST /patients/{patient_id}/health/portals/{provider}/connect      (SAFEZONE_DEMO=1 only, 404 otherwise)
POST /patients/{patient_id}/health/portals/{provider}/disconnect   (SAFEZONE_DEMO=1 only, 404 otherwise)

This is a demo switch, not a vendor link. Connecting serves the same sample week (health_sample.py) under that
source's name, labelled "Sample data, not from a real device". Nothing here calls Garmin, Whoop, Apple or LINE,
and nothing reads GARMIN_* secrets. Unknown providers are 404 (no such portal).

The one real path stays as it was: when SAFEZONE_HEALTH_PROVIDER=garmin and GARMIN_EXPORT_PATH is a valid export
for this patient (health_providers.load_provider), Garmin is reported as connected from that export. It is never
called an official API link, and the demo switch does not change it.
"""
import re
import sqlite3
from contextlib import contextmanager

from fastapi import HTTPException

if __package__:
    from .clock import clock
    from .health_providers import GARMIN_EXPORT_LABEL, load_provider
    from .health_sample import LABEL
else:
    from clock import clock
    from health_providers import GARMIN_EXPORT_LABEL, load_provider
    from health_sample import LABEL

PROVIDERS = {'garmin': 'Garmin', 'whoop': 'Whoop', 'apple_watch': 'Apple Watch'}


def create_tables(db):
    db.execute('''CREATE TABLE IF NOT EXISTS health_portals (
        patient_id TEXT NOT NULL, provider TEXT NOT NULL, state TEXT NOT NULL, connected_at TEXT,
        PRIMARY KEY (patient_id, provider)
    )''')


def portal_view(db, patient_id):
    rows = {r['provider']: r for r in db.execute(
        'SELECT provider, state, connected_at FROM health_portals WHERE patient_id=?', (patient_id,))}
    export = load_provider(patient_id).id == 'garmin'
    portals = []
    for pid, name in PROVIDERS.items():
        if pid == 'garmin' and export:
            portals.append({'id': pid, 'name': name, 'state': 'connected', 'connected_at': None,
                            'source': 'export', 'demo': False, 'label': GARMIN_EXPORT_LABEL, 'switchable': False})
            continue
        row = rows.get(pid)
        connected = row is not None and row['state'] == 'connected'
        portals.append({'id': pid, 'name': name, 'state': 'connected' if connected else 'disconnected',
                        'connected_at': row['connected_at'] if connected else None,
                        'source': 'sample', 'demo': True, 'label': LABEL, 'switchable': True})
    return {'patient_id': patient_id, 'source': 'sample', 'demo': True, 'label': LABEL,
            'writable': clock.enabled, 'portals': portals}


def register_health_portals(app, db_path):
    @contextmanager
    def database():
        db = sqlite3.connect(db_path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            yield db
        finally:
            db.close()

    with database() as db:
        create_tables(db)
        db.commit()

    def check_patient(patient_id):
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', patient_id):
            raise HTTPException(status_code=422, detail='Invalid patient ID')

    def check_writable(provider):
        if not clock.enabled:
            raise HTTPException(status_code=404, detail='Health portals are a demo switch. Start the API with SAFEZONE_DEMO=1.')
        if provider not in PROVIDERS:
            raise HTTPException(status_code=404, detail='Unknown health portal')

    @app.get('/patients/{patient_id}/health/portals', tags=['Health'])
    def get_portals(patient_id: str):
        check_patient(patient_id)
        with database() as db:
            return portal_view(db, patient_id)

    @app.post('/patients/{patient_id}/health/portals/{provider}/connect', tags=['Health'])
    def connect(patient_id: str, provider: str):
        check_writable(provider)
        check_patient(patient_id)
        with database() as db:
            # Idempotent: a second connect keeps the first connected_at.
            db.execute('''INSERT INTO health_portals (patient_id, provider, state, connected_at) VALUES (?, ?, 'connected', ?)
                ON CONFLICT(patient_id, provider) DO UPDATE SET
                    connected_at=CASE WHEN state='connected' THEN connected_at ELSE excluded.connected_at END,
                    state='connected' ''', (patient_id, provider, clock.now().isoformat()))
            db.commit()
            return portal_view(db, patient_id)

    @app.post('/patients/{patient_id}/health/portals/{provider}/disconnect', tags=['Health'])
    def disconnect(patient_id: str, provider: str):
        check_writable(provider)
        check_patient(patient_id)
        with database() as db:
            db.execute('''INSERT INTO health_portals (patient_id, provider, state, connected_at) VALUES (?, ?, 'disconnected', NULL)
                ON CONFLICT(patient_id, provider) DO UPDATE SET state='disconnected', connected_at=NULL''',
                       (patient_id, provider))
            db.commit()
            return portal_view(db, patient_id)
