"""Server-side sample heart-rate alerts, on the existing incident ladder.

A spike that stays above the resting+margin threshold for SAFEZONE_HR_DEBOUNCE_S (on the
demo clock) opens a LINE_SENT incident, or attaches to the patient's already-open one.
Stale GPS never triggers. Evaluation is called from GPS ingest and from the incident
routes, not from GET /health/live, so it still runs when the Health tab is closed.
"""
import json
import sqlite3
from datetime import datetime, timezone
from typing import Literal

if __package__:
    from .health_live import Reading, cooldown_s, debounce_s, iso, live_sample, signal_stale_after_s
    from .health_providers import week as provider_week
    from .ladder import service as incidents
else:
    from health_live import Reading, cooldown_s, debounce_s, iso, live_sample, signal_stale_after_s
    from health_providers import week as provider_week
    from ladder import service as incidents

Action = Literal['none', 'debouncing', 'cooldown', 'opened', 'attached', 'exists']


def create_tables(db: sqlite3.Connection) -> None:
    db.execute('''CREATE TABLE IF NOT EXISTS health_alert_state (
        patient_id TEXT PRIMARY KEY,
        above_since TEXT,
        last_alerted_at TEXT,
        last_incident_id INTEGER,
        last_bpm INTEGER
    )''')


def load_readings(db: sqlite3.Connection, patient_id: str, now: datetime) -> list[Reading]:
    """Newest first, already cut off at `now`, capped at 200."""
    rows = db.execute('''SELECT g.id, g.timestamp, g.latitude, g.longitude, g.scenario, r.state, r.assessment_json
        FROM gps_locations g LEFT JOIN risk_assessments r ON r.location_id = g.id
        WHERE g.patient_id=? AND julianday(g.timestamp) <= julianday(?)
        ORDER BY julianday(g.timestamp) DESC, g.id DESC LIMIT 200''',
                      (patient_id, now.astimezone(timezone.utc).isoformat())).fetchall()
    return [Reading(timestamp=parse_ts(r['timestamp']), latitude=r['latitude'], longitude=r['longitude'],
                    geofence_state=r['state'],
                    paused=bool(json.loads(r['assessment_json']).get('paused')) if r['assessment_json'] else False,
                    scenario=r['scenario'], location_id=r['id']) for r in rows]


def parse_ts(value: str) -> datetime:
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(timezone.utc)


def sample_note(bpm: int, threshold: int, resting: int) -> str:
    return (f'Sample heart-rate alert: {bpm} bpm (threshold {threshold} bpm, '
            f'resting {resting} + margin). Not from a real device.')


def _state(db: sqlite3.Connection, patient_id: str) -> sqlite3.Row | None:
    return db.execute('SELECT * FROM health_alert_state WHERE patient_id=?', (patient_id,)).fetchone()  # type: ignore[no-any-return]


def _save(db: sqlite3.Connection, patient_id: str, above_since: str | None,
          last_alerted_at: str | None, last_incident_id: int | None, last_bpm: int | None) -> None:
    db.execute('''INSERT INTO health_alert_state (patient_id, above_since, last_alerted_at, last_incident_id, last_bpm)
                  VALUES (?, ?, ?, ?, ?)
                  ON CONFLICT(patient_id) DO UPDATE SET
                    above_since=excluded.above_since, last_alerted_at=excluded.last_alerted_at,
                    last_incident_id=excluded.last_incident_id, last_bpm=excluded.last_bpm''',
               (patient_id, above_since, last_alerted_at, last_incident_id, last_bpm))


def _open(db: sqlite3.Connection, patient_id: str) -> sqlite3.Row | None:
    row = db.execute("SELECT * FROM incidents WHERE patient_id=? AND status='open'", (patient_id,)).fetchone()
    return row  # type: ignore[no-any-return]


def evaluate(db: sqlite3.Connection, patient_id: str, now: datetime, *, demo: bool, speed: float) -> Action:
    """Inspect the latest readings and, if a fresh spike has lasted long enough, open or attach an incident."""
    create_tables(db)
    readings = load_readings(db, patient_id, now)
    resting = provider_week(patient_id, now)['days'][-1]['resting_hr']
    live = live_sample(patient_id, now, readings, resting, stale_after_s=signal_stale_after_s(demo, speed))
    row = _state(db, patient_id)
    last_alerted = row['last_alerted_at'] if row else None
    last_incident = row['last_incident_id'] if row else None
    last_bpm = row['last_bpm'] if row else None

    if live['stale'] or live['last_reading_at'] is None or not live['heart_rate']['above_threshold']:
        if row:
            _save(db, patient_id, None, last_alerted, last_incident, last_bpm)
        return 'none'

    bpm = int(live['heart_rate']['bpm'])
    threshold = int(live['heart_rate']['threshold_bpm'])
    above_since = parse_ts(row['above_since']) if row and row['above_since'] else now
    if not (row and row['above_since']):
        _save(db, patient_id, iso(now), last_alerted, last_incident, bpm)
        if debounce_s() > 0:
            return 'debouncing'
        above_since = now
    else:
        _save(db, patient_id, row['above_since'], last_alerted, last_incident, bpm)

    if (now - above_since).total_seconds() < debounce_s():
        return 'debouncing'

    opened = _open(db, patient_id)
    note = sample_note(bpm, threshold, resting)
    if opened:
        # One LINE wave per incident: an incident that a heart-rate alert opened already told the family,
        # and attach_health itself refuses a second health step.
        hr_origin = db.execute("SELECT 1 FROM alerts WHERE id=? AND kind='heart_rate'", (opened['alert_id'],)).fetchone()
        if hr_origin or not incidents.attach_health(db, opened['id'], now, note):
            return 'exists'
        _save(db, patient_id, row['above_since'] if row and row['above_since'] else iso(now),
              iso(now), opened['id'], bpm)
        return 'attached'

    # B2: Found restarts the cooldown. A walk that keeps going after Found must not open a fresh incident at
    # last_alerted_at + cooldown, which was counted from the original raise, long before Found.
    found = [parse_ts(r['found_at']) for r in db.execute(
        "SELECT found_at FROM incidents WHERE patient_id=? AND status='found' AND found_at IS NOT NULL", (patient_id,))]
    stamps = ([parse_ts(last_alerted)] if last_alerted else []) + found
    if stamps and (now - max(stamps)).total_seconds() < cooldown_s():
        return 'cooldown'

    if not readings or readings[0].location_id == 0:
        return 'none'
    location_id = readings[0].location_id
    existing = db.execute('SELECT id FROM alerts WHERE location_id=?', (location_id,)).fetchone()
    if existing:
        # This reading already has a (usually zone-exit) alert, but no open incident (it was closed).
        # incidents.alert_id is unique, so we cannot reopen on that row. Wait for a newer reading.
        return 'none'
    cur = db.execute('''INSERT INTO alerts (patient_id, location_id, timestamp, message, kind)
                        VALUES (?, ?, ?, ?, 'heart_rate')''',
                     (patient_id, location_id, now.astimezone(timezone.utc).isoformat(timespec='microseconds'),
                      note))
    alert_id = cur.lastrowid
    if alert_id is None:
        return 'none'
    incident_id = incidents.open_incident(db, patient_id, alert_id, now, incidents.HEALTH_NOTE)
    if incident_id is None:
        return 'none'
    _save(db, patient_id, iso(now), iso(now), incident_id, bpm)
    return 'opened'
