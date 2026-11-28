"""Demo GPS ingestion API. Not secured for real patient data."""
import os
import json
import re
from uuid import uuid4
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Event, Lock, Thread
from typing import Annotated, Literal, Optional, Union
from zoneinfo import ZoneInfo

from urllib.parse import parse_qs

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

if __package__:
    from . import envfile
    envfile.load()
    from .clock import MAX_SPEED, clock
    from .origins import allowed_origins
    from . import companion_help, fall_alert
    from .geofencing import assess
    from . import line_notify, health_alert, health_live, health_providers, health_sample, voice_checkin_contract
    from .ladder import service as incidents, store as ladder_store
    from .ladder.states import IllegalTransition
    from .ladder.dispatcher import Dispatcher
    from .outings import due_prompts, iso, outing_zone, parse, status as outing_status
else:
    import envfile
    envfile.load()
    from clock import MAX_SPEED, clock
    from origins import allowed_origins
    import companion_help
    import fall_alert
    from geofencing import assess
    import line_notify
    from ladder import service as incidents, store as ladder_store
    from ladder.states import IllegalTransition
    from ladder.dispatcher import Dispatcher
    import health_alert
    import health_live
    import health_providers
    import health_sample
    import voice_checkin_contract
    from outings import due_prompts, iso, outing_zone, parse, status as outing_status

DB_PATH = Path(os.environ.get('GPS_DB_PATH', str(Path(__file__).parent / 'gps.db')))
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
LOCK = Lock()
CALL_AFTER = int(os.environ.get("SAFEZONE_CALL_AFTER_S", "300"))
# Sends ladder deliveries on its own thread (one per process: run a single uvicorn worker).
dispatcher = Dispatcher(lambda: incidents.dispatch_pending(database, LOCK, incidents.notifiers, clock.now))
cors_origins = allowed_origins  # SAFEZONE_CORS_ORIGINS, shared with the companion's realtime origin check


app = FastAPI(title='Dementia Safety GPS Demo API', version='0.1.0')
app.include_router(voice_checkin_contract.router)
if __package__:
    from .checkins import register_checkins
else:
    from checkins import register_checkins
register_checkins(app, DB_PATH)
if __package__:
    from .companion import register_companion
else:
    from companion import register_companion


def raise_care_help(patient_id: str) -> None:
    """The care companion heard a help phrase: raise it on the existing alert ladder (companion_help.py)."""
    with LOCK, database() as db:
        companion_help.request(db, patient_id, clock.now())
        db.commit()
    dispatcher.kick()


register_companion(app, DB_PATH, on_help=raise_care_help)
if __package__:
    from .timeline import register_timeline
else:
    from timeline import register_timeline
register_timeline(app, DB_PATH)  # read-only; its tables are created below and by register_companion
if __package__:
    from .health_portals import register_health_portals
else:
    from health_portals import register_health_portals
register_health_portals(app, DB_PATH)  # demo connect switches; writes 404 without SAFEZONE_DEMO=1
if __package__:
    from .care_services import register_care_services
else:
    from care_services import register_care_services
register_care_services(app)  # future integrations: provider stubs, no network; request 404 without SAFEZONE_DEMO=1
app.add_middleware(CORSMiddleware, allow_origins=cors_origins(), allow_credentials=False, allow_methods=['GET', 'POST', 'PUT', 'DELETE'], allow_headers=['*'])

@contextmanager
def database():
    connection = sqlite3.connect(DB_PATH, timeout=10, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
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
    db.execute('''CREATE TABLE IF NOT EXISTS safe_zone_configs (
        patient_id TEXT PRIMARY KEY, revision TEXT NOT NULL, zones_json TEXT NOT NULL
    )''')
    db.execute('''CREATE TABLE IF NOT EXISTS risk_assessments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, location_id INTEGER NOT NULL UNIQUE,
        patient_id TEXT NOT NULL, timestamp TEXT NOT NULL, revision TEXT NOT NULL,
        state TEXT NOT NULL, assessment_json TEXT NOT NULL,
        FOREIGN KEY(location_id) REFERENCES gps_locations(id)
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_risk_patient_time ON risk_assessments(patient_id, timestamp DESC, id DESC)')
    db.execute('''CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id TEXT NOT NULL,
        location_id INTEGER NOT NULL UNIQUE REFERENCES gps_locations(id),
        timestamp TEXT NOT NULL,
        message TEXT NOT NULL,
        acknowledged_at TEXT
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_alerts_patient ON alerts(patient_id, id DESC)')
    db.execute('CREATE TABLE IF NOT EXISTS line_events (id TEXT PRIMARY KEY, received_at TEXT NOT NULL)')
    # LINE accounts that have messaged or tapped SafeZone. Kept by /demo/reset, so the presenter stays linked.
    db.execute('CREATE TABLE IF NOT EXISTS line_users (user_id TEXT PRIMARY KEY, seen_at TEXT NOT NULL)')
    # Demo only: every LINE message SafeZone sends or receives, so the console can show the phones' LINE chats.
    db.execute('''CREATE TABLE IF NOT EXISTS demo_line_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT, patient_id TEXT NOT NULL, outing_id TEXT, at TEXT NOT NULL,
        side TEXT NOT NULL, who TEXT NOT NULL, direction TEXT NOT NULL, message TEXT NOT NULL, key TEXT,
        UNIQUE (outing_id, key))''')
    if 'kind' not in {row[1] for row in db.execute('PRAGMA table_info(alerts)')}:
        db.execute("ALTER TABLE alerts ADD COLUMN kind TEXT NOT NULL DEFAULT 'zone'")
    ladder_store.create_tables(db)
    health_alert.create_tables(db)
    db.execute('''CREATE TABLE IF NOT EXISTS places (
        patient_id TEXT PRIMARY KEY, places_json TEXT NOT NULL
    )''')
    db.execute('''CREATE TABLE IF NOT EXISTS emergency_contacts (
        patient_id TEXT PRIMARY KEY, contacts_json TEXT NOT NULL, helper_note TEXT NOT NULL DEFAULT ''
    )''')
    db.execute('''CREATE TABLE IF NOT EXISTS outings (
        id TEXT PRIMARY KEY, patient_id TEXT NOT NULL, title TEXT NOT NULL, place_name TEXT NOT NULL,
        latitude REAL NOT NULL, longitude REAL NOT NULL, radius_m REAL NOT NULL,
        start_utc TEXT NOT NULL, end_utc TEXT NOT NULL, repeat TEXT NOT NULL, tz TEXT NOT NULL,
        companion_name TEXT NOT NULL, companion_line_user_id TEXT, companion_token TEXT NOT NULL UNIQUE,
        checkin_interval_min INTEGER NOT NULL, travel_min INTEGER NOT NULL, cancelled_at TEXT
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_outings_patient ON outings(patient_id, start_utc)')
    db.execute('''CREATE TABLE IF NOT EXISTS outing_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, outing_id TEXT NOT NULL REFERENCES outings(id) ON DELETE CASCADE,
        occurrence_start TEXT NOT NULL, kind TEXT NOT NULL, timestamp TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_outing_events ON outing_events(outing_id, id)')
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
    return {'status': 'ok', 'mode': 'demo-only', 'demo': clock.enabled}

@app.post('/locations', status_code=201)
def post_location(location: LocationIn):
    if location.timestamp > clock.now() + timedelta(minutes=5):
        raise HTTPException(status_code=422, detail='timestamp is more than 5 minutes in the future')
    with LOCK, database() as db:
        cur = db.execute('''INSERT INTO gps_locations
            (patient_id, latitude, longitude, timestamp, accuracy_m, scenario)
            VALUES (?, ?, ?, ?, ?, ?)''', (
            location.patient_id, location.latitude, location.longitude,
            location.timestamp.astimezone(timezone.utc).isoformat(timespec='microseconds'),
            location.accuracy_m, location.scenario))
        location_id = cur.lastrowid
        config = db.execute('SELECT * FROM safe_zone_configs WHERE patient_id=?', (location.patient_id,)).fetchone()
        revision = config['revision'] if config else 'unconfigured'
        zones = json.loads(config['zones_json']) if config else []
        timestamp = location.timestamp.astimezone(timezone.utc).isoformat(timespec='microseconds')
        # Outings add a temporary zone while open and can pause the exit alert while travelling.
        reading_time = location.timestamp.astimezone(timezone.utc)
        live = [(o, outing_status(o, ev, reading_time)) for o, ev in load_outings(db, location.patient_id)]
        zones = zones + [outing_zone(o) for o, st in live if st['zone_open']]
        previous = db.execute('''SELECT * FROM risk_assessments WHERE patient_id=?
            ORDER BY timestamp DESC, id DESC LIMIT 1''', (location.patient_id,)).fetchone()
        late = previous is not None and timestamp <= previous['timestamp']
        confirmed = db.execute('''SELECT state FROM risk_assessments
            WHERE patient_id=? AND revision=? AND state IN ('inside', 'outside')
            AND json_extract(assessment_json, '$.out_of_order') = 0
            AND COALESCE(json_extract(assessment_json, '$.paused'), 0) = 0
            ORDER BY timestamp DESC, id DESC LIMIT 1''', (location.patient_id, revision)).fetchone()
        result = assess(location.latitude, location.longitude, location.accuracy_m, zones,
                        confirmed['state'] if confirmed and not late else None)
        reached = {z['outing_id'] for z in result['zones'] if z.get('outing_id') and z['state'] == 'inside'}
        travelling = [o for o, st in live if st['travel_active']]
        for o, st in live:
            if st['travel_active'] and o['id'] in reached:
                add_event(db, o['id'], st['occurrence_start'], 'arrived', reading_time, 'auto')
        # Only a reading that is not safely inside is paused; once inside, the normal rules resume.
        paused = any(o['id'] not in reached for o in travelling) and result['geofence_state'] != 'inside'
        if paused and result['crossing'] == 'exit':
            result['crossing'] = None
            result['reasons'].append('Left-safe-zone alert paused: a companion reported travelling for a planned outing.')
        result.update(patient_id=location.patient_id, location_id=location_id, timestamp=timestamp,
                      configuration_revision=revision, out_of_order=late, paused=paused,
                      outing_ids=[o['id'] for o, st in live if st['zone_open']])
        db.execute('''INSERT INTO risk_assessments
            (location_id, patient_id, timestamp, revision, state, assessment_json)
            VALUES (?, ?, ?, ?, ?, ?)''', (location_id, location.patient_id, timestamp, revision,
                                         result['geofence_state'], json.dumps(result)))
        if result['crossing'] == 'exit':
            alert = db.execute('''INSERT INTO alerts (patient_id, location_id, timestamp, message, kind)
                VALUES (?, ?, ?, ?, 'zone')''', (location.patient_id, location_id, timestamp,
                                        result['reasons'][0]))
            if incidents.open_for_exit(db, location.patient_id, alert.lastrowid, clock.now()) is None:
                # Another incident (heart rate or companion help) is open: the family still hears about the exit, once.
                incidents.attach_zone_exit(db, location.patient_id, clock.now())
        health_alert.evaluate(db, location.patient_id, clock.now(),
                              demo=clock.enabled, speed=clock.gap_speed())
        companion_help.retry_pending(db, location.patient_id, clock.now())
        db.commit()
    dispatcher.kick()  # deliveries are sent by the background thread; this reading never waits on a notifier
    return {'id': location_id, 'status': 'stored'}

def get_rows(query, parameters=()):
    with database() as db:
        return [dict(row) for row in db.execute(query, parameters).fetchall()]

@app.get('/patients/{patient_id}/location')
def get_latest(patient_id: str):
    items = get_rows('SELECT * FROM gps_locations WHERE patient_id=? ORDER BY julianday(timestamp) DESC, id DESC LIMIT 1', (patient_id,))
    if not items:
        raise HTTPException(status_code=404, detail='No GPS readings for this patient')
    return items[0]

@app.get('/patients/{patient_id}/history')
def get_history(patient_id: str, limit: int = Query(default=500, ge=1, le=2000)):
    rows = get_rows('SELECT * FROM gps_locations WHERE patient_id=? ORDER BY julianday(timestamp) DESC, id DESC LIMIT ?', (patient_id, limit))
    return list(reversed(rows))


class SafeZone(BaseModel):
    """Circular zone. Older clients send no `shape`, so circle stays the default."""
    shape: Literal['circle'] = 'circle'
    name: str = Field(min_length=1, max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_m: float = Field(gt=0, le=100000)


LatLng = tuple[Annotated[float, Field(ge=-90, le=90)], Annotated[float, Field(ge=-180, le=180)]]


class PolygonZone(BaseModel):
    """Zone drawn as connected points, [latitude, longitude] each; the shape closes itself."""
    shape: Literal['polygon']
    name: str = Field(min_length=1, max_length=80)
    points: list[LatLng] = Field(min_length=3, max_length=100)

    @field_validator('points')
    @classmethod
    def require_area(cls, points):
        if len({(round(lat, 7), round(lon, 7)) for lat, lon in points}) < 3:
            raise ValueError('a drawn zone needs at least three distinct points')
        return points


class SafeZoneConfig(BaseModel):
    zones: list[Union[PolygonZone, SafeZone]] = Field(max_length=20)


@app.put('/patients/{patient_id}/safe-zones')
def set_safe_zones(patient_id: str, config: SafeZoneConfig):
    # Use the same patient identifier rules as ingestion.
    if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', patient_id):
        raise HTTPException(status_code=422, detail='Invalid patient ID')
    revision = uuid4().hex
    zones = [zone.model_dump() for zone in config.zones]
    with LOCK, database() as db:
        db.execute('INSERT OR REPLACE INTO safe_zone_configs VALUES (?, ?, ?)',
                   (patient_id, revision, json.dumps(zones)))
        db.commit()
    return {'patient_id': patient_id, 'revision': revision, 'zones': zones}


@app.get('/patients/{patient_id}/safe-zones')
def get_safe_zones(patient_id: str):
    rows = get_rows('SELECT * FROM safe_zone_configs WHERE patient_id=?', (patient_id,))
    return {'patient_id': patient_id, 'revision': rows[0]['revision'] if rows else 'unconfigured',
            'zones': json.loads(rows[0]['zones_json']) if rows else []}


def require_patient_id(patient_id: str):
    if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', patient_id):
        raise HTTPException(status_code=422, detail='Invalid patient ID')


class Place(BaseModel):
    """A location the family has named, e.g. "Tom's house"."""
    name: str = Field(min_length=1, max_length=80)
    kind: Literal['home', 'family', 'shops', 'health', 'temple', 'park', 'other'] = 'other'
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    use_in_alerts: bool = True


class PlaceList(BaseModel):
    places: list[Place] = Field(max_length=50)


@app.put('/patients/{patient_id}/places')
def set_places(patient_id: str, config: PlaceList):
    require_patient_id(patient_id)
    places = [place.model_dump() for place in config.places]
    with LOCK, database() as db:
        db.execute('INSERT OR REPLACE INTO places VALUES (?, ?)', (patient_id, json.dumps(places)))
        db.commit()
    return {'patient_id': patient_id, 'places': places}


@app.get('/patients/{patient_id}/places')
def get_places(patient_id: str):
    rows = get_rows('SELECT * FROM places WHERE patient_id=?', (patient_id,))
    return {'patient_id': patient_id, 'places': json.loads(rows[0]['places_json']) if rows else []}


class EmergencyContact(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    role: str = Field(default='', max_length=80)
    phone: str = Field(pattern=r'^\+?[0-9][0-9 ()-]{2,31}$')
    notes: str = Field(default='', max_length=120)


class EmergencyContactList(BaseModel):
    """Contacts in the order the caregiver wants them called."""
    contacts: list[EmergencyContact] = Field(max_length=10)
    helper_note: str = Field(default='', max_length=500)


def require_demo_for_private():
    if not clock.enabled:
        raise HTTPException(status_code=404, detail='Contacts are only served when the API runs with SAFEZONE_DEMO=1.')


@app.put('/patients/{patient_id}/contacts', dependencies=[Depends(require_demo_for_private)])
def set_contacts(patient_id: str, config: EmergencyContactList):
    require_patient_id(patient_id)
    contacts = [contact.model_dump() for contact in config.contacts]
    with LOCK, database() as db:
        db.execute('INSERT OR REPLACE INTO emergency_contacts VALUES (?, ?, ?)',
                   (patient_id, json.dumps(contacts), config.helper_note))
        db.commit()
    return {'patient_id': patient_id, 'contacts': contacts, 'helper_note': config.helper_note}


@app.get('/patients/{patient_id}/contacts', dependencies=[Depends(require_demo_for_private)])
def get_contacts(patient_id: str):
    rows = get_rows('SELECT * FROM emergency_contacts WHERE patient_id=?', (patient_id,))
    if not rows:
        return {'patient_id': patient_id, 'contacts': [], 'helper_note': ''}
    return {'patient_id': patient_id, 'contacts': json.loads(rows[0]['contacts_json']),
            'helper_note': rows[0]['helper_note']}


@app.get('/patients/{patient_id}/risk/history')
def get_risk_history(patient_id: str, limit: int = Query(default=100, ge=1, le=2000)):
    rows = get_rows('SELECT * FROM risk_assessments WHERE patient_id=? ORDER BY timestamp DESC, id DESC LIMIT ?',
                    (patient_id, limit))
    return [dict(json.loads(row['assessment_json']), id=row['id']) for row in reversed(rows)]


@app.get('/patients/{patient_id}/risk')
def get_risk(patient_id: str):
    rows = get_risk_history(patient_id, 1)
    if not rows:
        raise HTTPException(status_code=404, detail='No risk assessment for this patient')
    return rows[0]


@app.get('/patients/{patient_id}/alerts')
def get_alerts(patient_id: str, limit: int = Query(default=100, ge=1, le=2000)):
    # Keep pending reviews visible ahead of acknowledged history.
    return get_rows("""SELECT * FROM alerts WHERE patient_id=?
        ORDER BY (acknowledged_at IS NULL) DESC, id DESC LIMIT ?""", (patient_id, limit))


@app.post('/patients/{patient_id}/alerts/{alert_id}/acknowledge')
def acknowledge_alert(patient_id: str, alert_id: int):
    with LOCK, database() as db:
        # COALESCE makes retries idempotent and preserves the first acknowledgement.
        cur = db.execute("""UPDATE alerts SET acknowledged_at=COALESCE(acknowledged_at, ?)
            WHERE id=? AND patient_id=?""",
            (clock.now().isoformat(timespec='microseconds'), alert_id, patient_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail='Alert not found for this patient')
        # Later exits join the open incident under their own alert id, so match the patient's open incident,
        # not the alert id. Alerts older than that incident (from a closed one) don't count as a reply to it.
        incident = db.execute("SELECT id FROM incidents WHERE patient_id=? AND status='open' AND alert_id<=?",
                              (patient_id, alert_id)).fetchone()
        if incident:
            incidents.reply(db, incident['id'], 'dashboard', clock.now())
        row = dict(db.execute('SELECT * FROM alerts WHERE id=? AND patient_id=?',
                              (alert_id, patient_id)).fetchone())
        db.commit()
        return row


# ---- Outings -------------------------------------------------------------------------------

def add_event(db, outing_id, occurrence_start, kind, moment, note=''):
    db.execute('INSERT INTO outing_events (outing_id, occurrence_start, kind, timestamp, note) VALUES (?, ?, ?, ?, ?)',
               (outing_id, occurrence_start, kind, iso(moment), note))


def load_outings(db, patient_id, outing_id=None):
    """[(outing row dict, [event dicts])] for one patient (or one outing)."""
    sql, args = 'SELECT * FROM outings WHERE patient_id=?', [patient_id]
    if outing_id:
        sql, args = sql + ' AND id=?', args + [outing_id]
    rows = [dict(r) for r in db.execute(sql + ' ORDER BY start_utc', args).fetchall()]
    events = {}
    for e in db.execute('SELECT * FROM outing_events WHERE outing_id IN (SELECT id FROM outings WHERE patient_id=?) ORDER BY id',
                        (patient_id,)).fetchall():
        events.setdefault(e['outing_id'], []).append(dict(e))
    return [(r, events.get(r['id'], [])) for r in rows]


class OutingIn(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    place_name: str = Field(min_length=1, max_length=80)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_m: float = Field(default=150, ge=20, le=2000)
    start: datetime
    end: datetime
    repeat: Literal['once', 'weekly'] = 'once'
    tz: str = Field(default='Asia/Bangkok', max_length=64)
    companion_name: str = Field(default='', max_length=80)
    companion_line_user_id: Optional[str] = Field(default=None, max_length=64)
    checkin_interval_min: Literal[0, 15, 30, 60] = 30
    travel_min: int = Field(default=30, ge=0, le=120)

    @field_validator('start', 'end')
    @classmethod
    def need_timezone(cls, dt):
        if dt.tzinfo is None or dt.utcoffset() is None:
            raise ValueError('times must include a timezone')
        return dt

    @field_validator('tz')
    @classmethod
    def known_zone(cls, name):
        try:
            ZoneInfo(name)
        except Exception:
            raise ValueError('unknown timezone')
        return name

    def check(self):
        if self.end <= self.start:
            raise HTTPException(status_code=422, detail='An outing must end after it starts')
        if self.end - self.start > timedelta(hours=24):
            raise HTTPException(status_code=422, detail='An outing can be at most 24 hours long')


LINE_USER_ID = re.compile(r'^U[0-9a-f]{32}$')


def configured_demo_line_user():
    """SAFEZONE_DEMO_LINE_USER_ID if it is a Messaging API user ID (U + 32 hex), not a LINE app ID like @name."""
    user = os.environ.get('SAFEZONE_DEMO_LINE_USER_ID', '').strip()
    return user if LINE_USER_ID.match(user) else None


def demo_line_user(db=None):
    """In demo mode, every companion without a LINE account is played by one real LINE account (the presenter's):
    SAFEZONE_DEMO_LINE_USER_ID, or else the LINE account that most recently messaged or tapped SafeZone."""
    if not clock.enabled:
        return None
    user = configured_demo_line_user()
    if user or db is None:
        return user
    row = db.execute('SELECT user_id FROM line_users ORDER BY seen_at DESC LIMIT 1').fetchone() or db.execute(
        "SELECT companion_line_user_id FROM outings WHERE companion_line_user_id IS NOT NULL "
        "AND companion_line_user_id != '' ORDER BY rowid DESC LIMIT 1").fetchone()
    return row[0] if row else None


def family_line_users(db, patient_id, skip_name=''):
    """{LINE user ID: [names]} for the caregivers (the ladder's recipients) who get LINE, except the companion who tapped.
    In demo mode a caregiver with no LINE account is played by the presenter's account, so names can share one ID."""
    demo_user = demo_line_user(db)
    users = {}
    for r in ladder_store.recipients(db, patient_id):
        if 'line' not in r.channels or (skip_name and r.name.casefold() == skip_name.casefold()):
            continue
        user = r.line_user_id if r.line_user_id and LINE_USER_ID.match(r.line_user_id) else demo_user
        if user:
            users.setdefault(user, []).append(r.name)
    return users


def notify_family(db, row, action, now):
    """Push a short LINE notice to the caregivers. Best effort: a failed push never stops the tap being recorded."""
    try:
        tz = ZoneInfo(row['tz'] or 'UTC')
    except Exception:
        tz = timezone.utc
    message = line_notify.family_message(row, action, now.astimezone(tz).strftime('%H:%M'), iso(now))   # iso(now) is what add_event stored
    if not message:
        return False
    users = family_line_users(db, row['patient_id'], row['companion_name'])
    log_line(db, row, 'family', ' and '.join(n for names in users.values() for n in names) or 'Family', 'bot', message, now)
    sent = False
    for user, names in users.items():
        text = message['text']
        if clock.enabled and user == demo_line_user(db):        # say who the presenter is standing in for
            text = f"[Demo: {' and '.join(n + chr(39) + 's' for n in names)} LINE]\n{text}"[:5000]
        sent = line_notify.push(user, [line_notify.text(text)]) or sent
    return sent


def line_recipient(db, row):
    """Who gets this outing's prompts. Resolved when sending, so outings planned before the demo account was known still work."""
    return row['companion_line_user_id'] or demo_line_user(db)


def outing_values(patient_id, body, outing_id, token, db=None):
    body.check()
    return (outing_id, patient_id, body.title, body.place_name, body.latitude, body.longitude, body.radius_m,
            iso(body.start), iso(body.end), body.repeat, body.tz, body.companion_name,
            body.companion_line_user_id or demo_line_user(db), token, body.checkin_interval_min, body.travel_min)


def snapshot(db, patient_id, outing_id, at=None):
    at = at or clock.now()
    for row, events in load_outings(db, patient_id, outing_id):
        return outing_status(row, events, at)
    raise HTTPException(status_code=404, detail='Outing not found for this patient')


@app.post('/patients/{patient_id}/outings', status_code=201)
def create_outing(patient_id: str, body: OutingIn):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        if db.execute('SELECT COUNT(*) FROM outings WHERE patient_id=?', (patient_id,)).fetchone()[0] >= 50:
            raise HTTPException(status_code=422, detail='Too many outings for this patient')
        outing_id = uuid4().hex
        db.execute('INSERT INTO outings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)',
                   outing_values(patient_id, body, outing_id, uuid4().hex, db))
        db.commit()
        return snapshot(db, patient_id, outing_id)


@app.put('/patients/{patient_id}/outings/{outing_id}')
def update_outing(patient_id: str, outing_id: str, body: OutingIn):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        old = db.execute('SELECT companion_token FROM outings WHERE id=? AND patient_id=?', (outing_id, patient_id)).fetchone()
        if not old:
            raise HTTPException(status_code=404, detail='Outing not found for this patient')
        values = outing_values(patient_id, body, outing_id, old['companion_token'], db)
        db.execute('''UPDATE outings SET title=?, place_name=?, latitude=?, longitude=?, radius_m=?, start_utc=?, end_utc=?,
            repeat=?, tz=?, companion_name=?, companion_line_user_id=?, checkin_interval_min=?, travel_min=?
            WHERE id=? AND patient_id=?''', values[2:13] + values[14:] + (outing_id, patient_id))
        db.commit()
        return snapshot(db, patient_id, outing_id)


@app.get('/patients/{patient_id}/outings')
def list_outings(patient_id: str, at: Optional[datetime] = None):
    require_patient_id(patient_id)
    at = (at or clock.now()).astimezone(timezone.utc)
    with database() as db:
        return {'patient_id': patient_id, 'at': iso(at),
                'outings': [outing_status(row, events, at) for row, events in load_outings(db, patient_id)]}


class OutingEventIn(BaseModel):
    kind: Literal['ended', 'extended', 'cancelled', 'departed']
    minutes: int = Field(default=30, ge=5, le=240)
    at: Optional[datetime] = None


@app.post('/patients/{patient_id}/outings/{outing_id}/events')
def outing_event(patient_id: str, outing_id: str, body: OutingEventIn):
    require_patient_id(patient_id)
    now = (body.at or clock.now()).astimezone(timezone.utc)
    with LOCK, database() as db:
        current = snapshot(db, patient_id, outing_id, now)
        add_event(db, outing_id, current['occurrence_start'], body.kind, now, str(body.minutes) if body.kind == 'extended' else '')
        db.commit()
        return snapshot(db, patient_id, outing_id, now)


def log_line(db, row, side, who, direction, message, now, key=None):
    """Demo only: keep a LINE message for the console's phones. A prompt is kept once, however often it is retried."""
    if clock.enabled:
        db.execute('INSERT OR IGNORE INTO demo_line_log (patient_id, outing_id, at, side, who, direction, message, key) '
                   'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                   (row['patient_id'], row['id'], iso(now), side, who or '', direction, json.dumps(message), key))


def send_prompt(db, row, events, kind, now, key):
    message = line_notify.build_message(row, kind)
    log_line(db, row, 'companion', row['companion_name'], 'bot', json.loads(json.dumps(message)), now, key)
    user = line_recipient(db, row)
    if not user and clock.enabled:
        # No LINE account linked: the prompt still reaches the demo console's simulated LINE phone.
        add_event(db, row['id'], outing_status(row, events, now)['occurrence_start'], 'prompted', now, key)
        return False
    if user and user == demo_line_user(db) and row['companion_name']:
        template = message['template']        # say who the presenter is standing in for
        template['text'] = f"[Demo: {row['companion_name']}'s LINE]\n{template['text']}"[:160]
    sent = line_notify.push(user, [message])
    st = outing_status(row, events, now)
    add_event(db, row['id'], st['occurrence_start'], 'prompted', now, key if sent else 'unsent:' + key)
    return sent


def run_dispatch(db, patient_id, now):
    sent = []
    for row, events in load_outings(db, patient_id):
        for prompt in due_prompts(row, events, now):
            if line_recipient(db, row) or clock.enabled:
                delivered = send_prompt(db, row, events, prompt['kind'], now, prompt['key'])
                sent.append({'outing_id': row['id'], 'kind': prompt['kind'], 'delivered': delivered})
    return sent


@app.post('/patients/{patient_id}/outings/dispatch')
def dispatch_prompts(patient_id: str, at: Optional[datetime] = None):
    """Send any prompts that are due. Meant to be called every minute or so by a scheduler."""
    require_patient_id(patient_id)
    now = (at or clock.now()).astimezone(timezone.utc)
    with LOCK, database() as db:
        sent = run_dispatch(db, patient_id, now)
        db.commit()
    return {'sent': sent}


def dispatch_everyone():
    with LOCK, database() as db:
        sent = []
        for (patient_id,) in db.execute('SELECT DISTINCT patient_id FROM outings').fetchall():
            sent += run_dispatch(db, patient_id, clock.now())
        db.commit()
    return sent


STOP_DISPATCH = Event()


def dispatch_loop(every_s):
    while not STOP_DISPATCH.wait(every_s):
        try:
            dispatch_everyone()
        except Exception as error:                       # keep the scheduler alive whatever one pass hits
            line_notify.log.warning('Prompt dispatch failed: %s', error)


@app.on_event('startup')
def start_dispatcher():
    """Send due prompts by themselves: always in demo mode, and in normal mode when SAFEZONE_AUTO_DISPATCH=1."""
    if clock.enabled or os.environ.get('SAFEZONE_AUTO_DISPATCH') == '1':
        STOP_DISPATCH.clear()
        Thread(target=dispatch_loop, args=(float(os.environ.get('SAFEZONE_DISPATCH_EVERY_S', '3')),), daemon=True).start()


@app.on_event('shutdown')
def stop_dispatcher():
    STOP_DISPATCH.set()


@app.post('/patients/{patient_id}/outings/{outing_id}/ask')
def ask_companion(patient_id: str, outing_id: str, at: Optional[datetime] = None):
    """The caregiver's 'Ask <companion> now' button."""
    require_patient_id(patient_id)
    now = (at or clock.now()).astimezone(timezone.utc)
    with LOCK, database() as db:
        for row, events in load_outings(db, patient_id, outing_id):
            st = outing_status(row, events, now)
            kind = 'depart' if st['phase'] in ('upcoming', 'starting') else 'arrive' if st['phase'] == 'travelling' else 'checkin'
            connected = bool(line_recipient(db, row))
            delivered = (connected or clock.enabled) and send_prompt(db, row, events, kind, now, f'ask:{iso(now)}')
            db.commit()
            missing = ('No LINE account is linked to this companion, so the card is only on the demo\'s LINE phone. To get it on your '
                       'own LINE, set SAFEZONE_DEMO_LINE_USER_ID or send "join CODE" to the Official Account.' if clock.enabled else
                       'No LINE account is linked to this companion')
            reason = '' if delivered else (line_notify.last_error if connected else missing)
            return {'kind': kind, 'delivered': delivered, 'companion_connected': connected, 'reason': reason}
    raise HTTPException(status_code=404, detail='Outing not found for this patient')


# ---- Companion page (no account: the secret token in the link is the credential) -----------

COMPANION_ACTIONS = {'depart': ('departed', ''), 'arrived': ('arrived', 'tap'), 'ok': ('ok', ''),
                     'need_help': ('need_help', ''), 'cannot_see': ('cannot_see', ''), 'home': ('ended', ''),
                     'not_yet': ('snoozed', '')}


def companion_view(db, token, now):
    row = db.execute('SELECT * FROM outings WHERE companion_token=?', (token,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail='This check-in link is not valid')
    row = dict(row)
    events = [dict(e) for e in db.execute('SELECT * FROM outing_events WHERE outing_id=? ORDER BY id', (row['id'],)).fetchall()]
    return row, events, outing_status(row, events, now)


@app.get('/checkin/{token}')
def companion_get(token: str, at: Optional[datetime] = None):
    now = (at or clock.now()).astimezone(timezone.utc)
    with database() as db:
        row, events, st = companion_view(db, token, now)
    prompt = ({'starting': 'depart', 'upcoming': 'depart', 'travelling': 'arrive', 'not_arrived': 'arrive'}.get(st['phase'])
              or ('checkin' if st['phase'] in ('at_destination', 'overdue') else 'none'))
    return {'title': st['title'], 'place_name': st['place_name'], 'start': st['start'], 'end': st['end'],
            'phase': st['phase'], 'prompt': prompt, 'travel_min': st['travel_min'], 'travel_until': st['travel_until'],
            'companion_name': st['companion_name']}


class CompanionAction(BaseModel):
    action: Literal['depart', 'arrived', 'ok', 'need_help', 'cannot_see', 'home', 'not_yet']
    at: Optional[datetime] = None


def record_companion_action(db, token, action, now):
    kind, note = COMPANION_ACTIONS[action]
    row, events, st = companion_view(db, token, now)
    if st['phase'] in ('cancelled', 'ended', 'closed'):
        raise HTTPException(status_code=409, detail='This outing is no longer active')
    add_event(db, row['id'], st['occurrence_start'], kind, now, note)
    notify_family(db, row, action, now)
    return row


@app.post('/checkin/{token}')
def companion_post(token: str, body: CompanionAction):
    now = (body.at or clock.now()).astimezone(timezone.utc)
    with LOCK, database() as db:
        record_companion_action(db, token, body.action, now)
        db.commit()
    return {'status': 'recorded', 'action': body.action}


# ---- LINE webhook ---------------------------------------------------------------------------

JOIN = re.compile(r'^\s*join\s+([A-Za-z0-9_-]{8,})\s*$', re.IGNORECASE)
CONFIRM = {'depart': 'Thank you. Have a safe journey. The left-safe-zone alert is paused while you travel.',
           'arrived': 'Thank you, arrival noted.', 'ok': 'Thank you, noted that Mum is fine.',
           'need_help': 'Thank you. The family has been told you need a hand.',
           'cannot_see': "Thank you. The family has been told you can't see her.",
           'home': 'Thank you, outing finished.', 'not_yet': 'No problem, we will ask again later.'}
HELP_TEXT = ('Hello. This is SafeZone. To get check-in prompts for an outing, send the message "join CODE" using the link '
             'the family shared with you.')


def line_join(db, user_id, token):
    row = db.execute('SELECT id, patient_id, companion_name FROM outings WHERE companion_token=?', (token,)).fetchone()
    if not row:
        return "That code isn't valid. Please ask the family to send the link again."
    db.execute('UPDATE outings SET companion_line_user_id=? WHERE id=?', (user_id, row['id']))
    if row['companion_name']:
        db.execute("UPDATE outings SET companion_line_user_id=? WHERE patient_id=? AND companion_name=? "
                   "AND (companion_line_user_id IS NULL OR companion_line_user_id='')", (user_id, row['patient_id'], row['companion_name']))
    return f"Thank you{', ' + row['companion_name'] if row['companion_name'] else ''}. You are connected and will get check-in prompts here."


TAP_LABELS = {action: label for _, _, buttons in line_notify.TEXT['en'].values() for label, action in buttons}
TAP_LABELS.setdefault('home', 'Taking her home')


def companion_tap(db, token, action, now):
    """A companion tapped a button on a LINE card. Returns SafeZone's reply. In the demo, both go in the chat log."""
    row = db.execute('SELECT * FROM outings WHERE companion_token=?', (token,)).fetchone()
    if row:
        log_line(db, row, 'companion', row['companion_name'], 'user', line_notify.text(TAP_LABELS.get(action, action)), now)
    try:
        record_companion_action(db, token, action, now)
        answer = CONFIRM[action]
    except HTTPException as error:
        if error.status_code != 409:
            raise
        answer = 'This outing has already finished, so nothing was recorded.'
    if row:
        log_line(db, row, 'companion', row['companion_name'], 'bot', line_notify.text(answer), now)
    return answer


def line_postback(db, user_id, data, now):
    fields = {k: v[0] for k, v in parse_qs(data).items()}
    action, token = fields.get('a'), fields.get('t')
    if action not in COMPANION_ACTIONS or not token:
        return None
    row = db.execute('SELECT companion_line_user_id FROM outings WHERE companion_token=?', (token,)).fetchone()
    if not row or (row['companion_line_user_id'] and row['companion_line_user_id'] != user_id):
        return "That button isn't valid for your account."
    return companion_tap(db, token, action, now)


def process_line_events(payload):
    now = clock.now()
    replies = []
    with LOCK, database() as db:
        for event in payload.get('events', []):
            event_id = event.get('webhookEventId')
            if event_id:
                if db.execute('SELECT 1 FROM line_events WHERE id=?', (event_id,)).fetchone():
                    continue
                db.execute('INSERT INTO line_events VALUES (?, ?)', (event_id, iso(now)))
            user_id = (event.get('source') or {}).get('userId')
            if user_id and LINE_USER_ID.match(user_id):
                db.execute('INSERT OR REPLACE INTO line_users VALUES (?, ?)', (user_id, iso(now)))
            kind, answer = event.get('type'), None
            if kind == 'follow':
                answer = HELP_TEXT
            elif kind == 'message' and (event.get('message') or {}).get('type') == 'text':
                joined = JOIN.match(event['message'].get('text', ''))
                answer = line_join(db, user_id, joined.group(1)) if joined and user_id else HELP_TEXT
            elif kind == 'postback' and user_id:
                answer = line_postback(db, user_id, (event.get('postback') or {}).get('data', ''), now)
            if answer:
                replies.append((event.get('replyToken'), answer))
        db.commit()
    for reply_token, answer in replies:
        line_notify.reply(reply_token, [line_notify.text(answer)])
    return len(replies)


@app.post('/line/webhook')
async def line_webhook(request: Request):
    """Receives LINE events. The signature, not a login, proves the request came from LINE."""
    secret = os.environ.get('LINE_CHANNEL_SECRET')
    if not secret:
        raise HTTPException(status_code=503, detail='LINE_CHANNEL_SECRET is not set')
    raw = await request.body()
    if not line_notify.verify_signature(raw, request.headers.get('x-line-signature', ''), secret):
        raise HTTPException(status_code=401, detail='Bad LINE signature')
    try:
        payload = json.loads(raw or b'{}')
    except ValueError:
        raise HTTPException(status_code=400, detail='Body is not JSON')
    await run_in_threadpool(process_line_events, payload)
    return {}


# ---- Demo console (only when SAFEZONE_DEMO=1) -----------------------------------------------

def require_demo():
    if not clock.enabled:
        raise HTTPException(status_code=404, detail='Demo mode is off. Start the API with SAFEZONE_DEMO=1.')


@app.get('/demo/line')
def demo_line_status(patient_id: str = 'patient_001'):
    """Which LINE settings the API has, so the demo console can say what is missing. Never returns the values."""
    require_demo()
    with database() as db:
        demo_user = bool(demo_line_user(db))
        family = bool(family_line_users(db, patient_id))
    configured = os.environ.get('SAFEZONE_DEMO_LINE_USER_ID', '').strip()
    return {'token': bool(os.environ.get('LINE_CHANNEL_ACCESS_TOKEN')), 'secret': bool(os.environ.get('LINE_CHANNEL_SECRET')),
            'demo_user': demo_user, 'family': family, 'demo_user_invalid': bool(configured) and not configured_demo_line_user()}


@app.get('/demo/line/chat')
def demo_line_chat(patient_id: str = 'patient_001', after: int = Query(default=0, ge=0)):
    """The LINE messages SafeZone sent or received for this patient, oldest first: the console's simulated phones."""
    require_demo()
    with database() as db:
        rows = db.execute('SELECT * FROM demo_line_log WHERE patient_id=? AND id>? ORDER BY id', (patient_id, after)).fetchall()
        outing_ids = {r['outing_id'] for r in rows if r['outing_id']}
        tokens = {o['id']: o['companion_token'] for o in db.execute(
            f"SELECT id, companion_token FROM outings WHERE id IN ({','.join('?' * len(outing_ids))})", tuple(outing_ids))} if outing_ids else {}
    return [{'id': r['id'], 'at': r['at'], 'side': r['side'], 'who': r['who'], 'direction': r['direction'],
             'outing_id': r['outing_id'], 'token': tokens.get(r['outing_id']), 'message': json.loads(r['message'])} for r in rows]


class DemoTap(BaseModel):
    token: str = Field(min_length=1, max_length=200)
    action: Literal['depart', 'arrived', 'ok', 'need_help', 'cannot_see', 'home', 'not_yet']


@app.post('/demo/line/tap')
def demo_line_tap(body: DemoTap):
    """A button tapped on the console's simulated LINE phone: recorded exactly like a tap on real LINE."""
    require_demo()
    with LOCK, database() as db:
        if not db.execute('SELECT 1 FROM outings WHERE companion_token=?', (body.token,)).fetchone():
            raise HTTPException(status_code=404, detail='This check-in link is not valid')
        answer = companion_tap(db, body.token, body.action, clock.now().astimezone(timezone.utc))
        db.commit()
    return {'status': 'recorded', 'action': body.action, 'reply': answer}


@app.get('/demo/clock')
def demo_clock():
    """Always answers, so apps can tell demo mode from normal mode. 'now' is the API's current time."""
    return clock.snapshot()


class ClockIn(BaseModel):
    speed: Optional[float] = Field(default=None, ge=0, le=MAX_SPEED)
    to: Optional[datetime] = None

    @field_validator('to')
    @classmethod
    def need_timezone(cls, dt):
        if dt is not None and (dt.tzinfo is None or dt.utcoffset() is None):
            raise ValueError('to must include a timezone')
        return dt


@app.post('/demo/clock')
def demo_set_clock(body: ClockIn):
    require_demo()
    clock.set(speed=body.speed, to=body.to)
    return clock.snapshot()


class DemoReset(BaseModel):
    patient_id: str = Field(default='patient_001', min_length=1, max_length=64, pattern=r'^[a-zA-Z0-9_-]+$')
    keep_outings: bool = False
    reset_clock: bool = True


@app.post('/demo/reset')
def demo_reset(body: DemoReset = DemoReset()):
    """Clear a patient's readings, alerts and outing history so a scenario starts clean. Safe zones stay."""
    require_demo()
    with LOCK, database() as db:
        pid = body.patient_id
        db.execute('DELETE FROM incident_deliveries WHERE incident_id IN (SELECT id FROM incidents WHERE patient_id=?)', (pid,))
        db.execute('DELETE FROM incident_steps WHERE incident_id IN (SELECT id FROM incidents WHERE patient_id=?)', (pid,))
        db.execute('DELETE FROM health_alert_state WHERE patient_id=?', (pid,))
        companion_help.create_tables(db)
        db.execute('DELETE FROM care_help_state WHERE patient_id=?', (pid,))
        fall_alert.create_tables(db)
        db.execute('DELETE FROM fall_alert_state WHERE patient_id=?', (pid,))
        db.execute('DELETE FROM incidents WHERE patient_id=?', (pid,))
        db.execute('DELETE FROM alerts WHERE patient_id=?', (pid,))
        db.execute('DELETE FROM risk_assessments WHERE patient_id=?', (pid,))
        db.execute('DELETE FROM gps_locations WHERE patient_id=?', (pid,))
        db.execute('DELETE FROM demo_line_log WHERE patient_id=?', (pid,))
        if body.keep_outings:
            db.execute('DELETE FROM outing_events WHERE outing_id IN (SELECT id FROM outings WHERE patient_id=?)', (pid,))
        else:
            db.execute('DELETE FROM outing_events WHERE outing_id IN (SELECT id FROM outings WHERE patient_id=?)', (pid,))
            db.execute('DELETE FROM outings WHERE patient_id=?', (pid,))
        db.commit()
    if body.reset_clock:
        clock.reset()
    return clock.snapshot()


@app.post('/patients/{patient_id}/health/fall', tags=['Health'])
def simulate_fall(patient_id: str):
    """Demo only: a simulated 'fall_detected' event on the alert ladder (fall_alert.py). Fall detection is a possible
    tracker-hardware capability, not confirmed. 409 when her newest reading is missing or already carries an alert."""
    require_demo()
    require_patient_id(patient_id)
    with LOCK, database() as db:
        result = fall_alert.request(db, patient_id, clock.now())
        db.commit()
    if result == 'no_reading':
        raise HTTPException(status_code=409, detail='No fresh location reading to attach the fall to. Post a reading first.')
    dispatcher.kick()
    return {'result': result}


class IncidentActor(BaseModel):
    by: str = Field(min_length=1, max_length=64)


def incident_row(db, patient_id, incident_id):
    row = db.execute('SELECT * FROM incidents WHERE patient_id=? AND id=?', (patient_id, incident_id)).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail='Incident not found for this patient')
    return row


@app.get('/patients/{patient_id}/health/sample')
def get_health_sample(patient_id: str):
    require_patient_id(patient_id)
    return health_providers.week(patient_id, clock.now())


@app.get('/patients/{patient_id}/health/live')
def get_health_live(patient_id: str):
    """Sample heart rate for this moment on the demo clock. Read-only: it never opens an incident."""
    require_patient_id(patient_id)
    now = clock.now()
    with database() as db:
        readings = health_alert.load_readings(db, patient_id, now)
        week = health_providers.week(patient_id, now)
        resting = week['days'][-1]['resting_hr']
        payload = health_live.live_sample(
            patient_id, now, readings, resting,
            stale_after_s=health_live.signal_stale_after_s(clock.enabled, clock.gap_speed()))
        open_row = db.execute("SELECT * FROM incidents WHERE patient_id=? AND status='open'", (patient_id,)).fetchone()
        payload['alert'] = None
        if open_row:
            rendered = incidents.render(db, open_row, CALL_AFTER)
            has_health = any(step['kind'] == 'health' for step in rendered['steps'])
            hr_origin = db.execute(
                "SELECT 1 FROM alerts WHERE id=? AND kind='heart_rate'", (open_row['alert_id'],)
            ).fetchone()
            source = 'heart_rate' if hr_origin else ('attached' if has_health else None)
            # Only claim the family was alerted about the heart rate once a heart-rate LINE step exists:
            # an open zone-exit incident during the HR debounce has not told anyone about the heart rate.
            if source is not None:
                payload['alert'] = {
                    'incident_id': rendered['id'], 'stage': rendered['stage'], 'status': rendered['status'],
                    'mock': rendered['mock'], 'sample': True, 'source': source,
                }
        payload['provider'] = week['provider']
        return payload


class RecipientIn(BaseModel):
    id: str = Field(pattern=r'^[a-z0-9_-]{1,32}$')
    name: str = Field(min_length=1, max_length=80)
    relation: str = Field(max_length=80)
    channels: list[Literal['line', 'call']] = Field(min_length=1)
    line_user_id: str | None = Field(default=None, pattern=r'^U[0-9a-f]{32}$')
    phone: str | None = Field(default=None, pattern=r'^\+?[0-9][0-9 ()-]{2,31}$')
    priority: int = Field(ge=1, le=99)

    @field_validator('channels')
    @classmethod
    def unique_channels(cls, value: list[str]) -> list[str]:
        if len(value) != len(set(value)):
            raise ValueError('channels must be unique')
        return value

class RecipientList(BaseModel):
    recipients: list[RecipientIn] = Field(max_length=10)

    @field_validator('recipients')
    @classmethod
    def unique_ids(cls, value: list[RecipientIn]) -> list[RecipientIn]:
        if len({r.id for r in value}) != len(value):
            raise ValueError('recipient ids must be unique')
        return value

def require_demo_for_recipients() -> None:
    if not clock.enabled:
        raise HTTPException(status_code=404, detail='Recipients are only served when the API runs with SAFEZONE_DEMO=1.')

@app.get('/patients/{patient_id}/recipients', dependencies=[Depends(require_demo_for_recipients)])
def get_recipients(patient_id: str):
    from dataclasses import asdict
    require_patient_id(patient_id)
    with LOCK, database() as db:
        items = ladder_store.recipients(db, patient_id)
        return {'patient_id': patient_id, 'recipients': [asdict(r) for r in items], 'placeholder': items[0].placeholder}

@app.put('/patients/{patient_id}/recipients', dependencies=[Depends(require_demo_for_recipients)])
def set_recipients(patient_id: str, body: RecipientList):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        db.execute('DELETE FROM recipients WHERE patient_id=?', (patient_id,))
        for r in body.recipients:
            db.execute('INSERT INTO recipients VALUES (?, ?, ?, ?, ?, ?, ?, ?)', (patient_id, r.id, r.name, r.relation, json.dumps(r.channels), r.line_user_id, r.phone, r.priority))
        db.commit()
    return get_recipients(patient_id)

def dispatch_ladder() -> None:
    dispatcher.kick()

@app.get('/patients/{patient_id}/incidents')
def list_incidents(patient_id: str, status: Literal['open', 'found', 'all'] = 'all'):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        health_alert.evaluate(db, patient_id, clock.now(),
                              demo=clock.enabled, speed=clock.gap_speed())
        companion_help.retry_pending(db, patient_id, clock.now())
        incidents.escalate_due(db, patient_id, clock.now(), CALL_AFTER)
        db.commit()
    dispatch_ladder()
    with LOCK, database() as db:
        rows = db.execute('SELECT * FROM incidents WHERE patient_id=? AND (? = ? OR status=?) ORDER BY julianday(opened_at) DESC, id DESC LIMIT 50', (patient_id, status, 'all', status)).fetchall()
        return [incidents.render(db, row, CALL_AFTER) for row in rows]

@app.post('/patients/{patient_id}/incidents/escalate')
def escalate_incidents(patient_id: str):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        health_alert.evaluate(db, patient_id, clock.now(),
                              demo=clock.enabled, speed=clock.gap_speed())
        companion_help.retry_pending(db, patient_id, clock.now())
        ids = incidents.escalate_due(db, patient_id, clock.now(), CALL_AFTER)
        db.commit()
    dispatch_ladder()
    return {'escalated': ids}

@app.get('/patients/{patient_id}/incidents/{incident_id}')
def get_incident(patient_id: str, incident_id: int):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        incident_row(db, patient_id, incident_id)
        incidents.escalate_due(db, patient_id, clock.now(), CALL_AFTER)
        db.commit()
    dispatch_ladder()
    with LOCK, database() as db:
        return incidents.render(db, incident_row(db, patient_id, incident_id), CALL_AFTER)

@app.post('/patients/{patient_id}/incidents/{incident_id}/reply')
def reply_incident(patient_id: str, incident_id: int, body: IncidentActor):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        incident_row(db, patient_id, incident_id)
        try:
            incidents.reply(db, incident_id, body.by, clock.now())
        except IllegalTransition as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        db.commit()
        return incidents.render(db, incident_row(db, patient_id, incident_id), CALL_AFTER)

@app.post('/patients/{patient_id}/incidents/{incident_id}/found')
def found_incident(patient_id: str, incident_id: int, body: IncidentActor):
    require_patient_id(patient_id)
    with LOCK, database() as db:
        incident_row(db, patient_id, incident_id)
        try:
            incidents.mark_found(db, incident_id, body.by, clock.now())
        except IllegalTransition as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        db.commit()
        return incidents.render(db, incident_row(db, patient_id, incident_id), CALL_AFTER)
