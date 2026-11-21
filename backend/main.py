"""Demo GPS ingestion API. Not secured for real patient data."""
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Literal

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

DB_PATH = Path(os.environ.get('GPS_DB_PATH', str(Path(__file__).parent / 'gps.db')))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
LOCK = Lock()
app = FastAPI(title='Dementia Safety GPS Demo API', version='0.1.0')
app.add_middleware(CORSMiddleware, allow_origins=['http://localhost:3000', 'http://127.0.0.1:3000'], allow_credentials=False, allow_methods=['GET', 'POST'], allow_headers=['*'])

@contextmanager
def database():
    connection = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
    finally:
        connection.close()

with database() as db:
    db.execute('''CREATE TABLE IF NOT EXISTS gps_locations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        timestamp TEXT NOT NULL,
        accuracy_m REAL NOT NULL,
        scenario TEXT NOT NULL DEFAULT 'normal'
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_gps_patient_time ON gps_locations(patient_id, id DESC)')
    db.commit()

class LocationIn(BaseModel):
    patient_id: str = Field(min_length=1, max_length=64, pattern=r'^[a-zA-Z0-9_-]+$')
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    timestamp: datetime
    accuracy_m: float = Field(ge=0, le=10000)
    scenario: Literal['normal', 'deviation', 'wandering'] = 'normal'

    @field_validator('timestamp')
    @classmethod
    def require_timezone(cls, dt):
        if dt.tzinfo is None or dt.utcoffset() is None:
            raise ValueError('timestamp must include a timezone')
        return dt

@app.get('/health')
def health():
    return {'status': 'ok', 'mode': 'demo-only'}

@app.post('/locations', status_code=201)
def post_location(location: LocationIn):
    with LOCK, database() as db:
        cur = db.execute('''INSERT INTO gps_locations
            (patient_id, latitude, longitude, timestamp, accuracy_m, scenario)
            VALUES (?, ?, ?, ?, ?, ?)''', (
            location.patient_id, location.latitude, location.longitude,
            location.timestamp.astimezone(timezone.utc).isoformat(),
            location.accuracy_m, location.scenario))
        db.commit()
        return {'id': cur.lastrowid, 'status': 'stored'}

def get_rows(query, parameters=()):
    with database() as db:
        return [dict(row) for row in db.execute(query, parameters).fetchall()]

@app.get('/patients/{patient_id}/location')
def get_latest(patient_id: str):
    items = get_rows('SELECT * FROM gps_locations WHERE patient_id=? ORDER BY id DESC LIMIT 1', (patient_id,))
    if not items:
        raise HTTPException(status_code=404, detail='No GPS readings for this patient')
    return items[0]

@app.get('/patients/{patient_id}/history')
def get_history(patient_id: str, limit: int = Query(default=500, ge=1, le=2000)):
    rows = get_rows('SELECT * FROM gps_locations WHERE patient_id=? ORDER BY id DESC LIMIT ?', (patient_id, limit))
    return list(reversed(rows))
