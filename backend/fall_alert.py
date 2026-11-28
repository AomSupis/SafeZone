"""Fall detection framework: a 'fall_detected' event on the existing incident ladder, like a heart-rate spike.

Fall detection is a POSSIBLE capability of some tracker hardware. It is not confirmed for any device SafeZone uses,
and nothing here talks to a device: in the demo the event comes from the console's 'Simulate fall' button
(POST /patients/{id}/health/fall, SAFEZONE_DEMO=1 only).

Ladder behaviour (same shape as health_alert / companion_help):
* no incident open -> a labelled 'fall_detected' alert on her newest reading opens one; the usual LINE wave, then the call;
* an incident is open -> ONE extra 'fall' step on it (no second incident), once per incident;
* repeats inside SAFEZONE_FALL_COOLDOWN_S after the last raise are ignored ('debounced').

LINE text: the family's LINE message is the step note. This module only uses the ladder's existing generic note
(incidents.LINE_NOTE, 'LINE alert to the care circle'); it adds no LINE wording of its own and does not touch the
LINE notifier. The fall wording below is app copy (the alert row) only.
"""
import os
import sqlite3
from datetime import datetime, timezone
from typing import Literal

if __package__:
    from .ladder import service as incidents
else:
    from ladder import service as incidents

ALERT_KIND = 'fall_detected'
STEP_KIND = 'fall'
DEFAULT_COOLDOWN_S = 600
ALERT_MESSAGE = ('Possible fall (simulated in the demo). Fall detection is a possible tracker-hardware capability, '
                 'not confirmed. Call her to check she is all right.')

Result = Literal['opened', 'attached', 'exists', 'debounced', 'no_reading']


def cooldown_s() -> int:
    try:
        return max(0, min(86400, int(os.environ.get('SAFEZONE_FALL_COOLDOWN_S', DEFAULT_COOLDOWN_S))))
    except ValueError:
        return DEFAULT_COOLDOWN_S


def create_tables(db: sqlite3.Connection) -> None:
    db.execute('''CREATE TABLE IF NOT EXISTS fall_alert_state (
        patient_id TEXT PRIMARY KEY, last_raised_at TEXT, last_incident_id INTEGER)''')


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec='seconds')


def _parse(value: str) -> datetime:
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(timezone.utc)


def _save(db: sqlite3.Connection, patient_id: str, last: str | None, incident_id: int | None) -> None:
    db.execute('''INSERT INTO fall_alert_state (patient_id, last_raised_at, last_incident_id) VALUES (?, ?, ?)
                  ON CONFLICT(patient_id) DO UPDATE SET last_raised_at=excluded.last_raised_at,
                  last_incident_id=excluded.last_incident_id''', (patient_id, last, incident_id))


def request(db: sqlite3.Connection, patient_id: str, now: datetime) -> Result:
    """Raise a fall on the ladder. 'no_reading' means her newest reading is missing or already carries an alert
    (an alert is tied to one reading); post a fresh reading and try again."""
    create_tables(db)
    row = db.execute('SELECT * FROM fall_alert_state WHERE patient_id=?', (patient_id,)).fetchone()
    last = row['last_raised_at'] if row else None
    if last and (now - _parse(last)).total_seconds() < cooldown_s():
        return 'debounced'
    open_row = db.execute("SELECT * FROM incidents WHERE patient_id=? AND status='open'", (patient_id,)).fetchone()
    if open_row:
        opened_by_fall = db.execute('SELECT 1 FROM alerts WHERE id=? AND kind=?', (open_row['alert_id'], ALERT_KIND)).fetchone()
        if opened_by_fall or not incidents.attach_step(db, open_row['id'], STEP_KIND, now, incidents.LINE_NOTE):
            return 'exists'
        _save(db, patient_id, _iso(now), open_row['id'])
        return 'attached'
    newest = db.execute('''SELECT g.id, EXISTS (SELECT 1 FROM alerts a WHERE a.location_id=g.id) AS taken
                           FROM gps_locations g WHERE g.patient_id=? AND julianday(g.timestamp) <= julianday(?)
                           ORDER BY julianday(g.timestamp) DESC, g.id DESC LIMIT 1''',
                        (patient_id, now.astimezone(timezone.utc).isoformat())).fetchone()
    if newest is None or newest['taken']:
        return 'no_reading'
    cur = db.execute('INSERT INTO alerts (patient_id, location_id, timestamp, message, kind) VALUES (?, ?, ?, ?, ?)',
                     (patient_id, newest['id'], now.astimezone(timezone.utc).isoformat(timespec='microseconds'),
                      ALERT_MESSAGE, ALERT_KIND))
    if cur.lastrowid is None:
        return 'no_reading'
    incident_id = incidents.open_incident(db, patient_id, cur.lastrowid, now, incidents.LINE_NOTE)
    if incident_id is None:
        raise RuntimeError('no open incident was expected here')
    _save(db, patient_id, _iso(now), incident_id)
    return 'opened'
