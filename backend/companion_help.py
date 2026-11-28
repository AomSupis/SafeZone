"""Care-companion help phrases -> the existing alert ladder (and nothing else).

When someone tells the care companion she needs help, the family hears about it through the same incident ladder
as a zone exit or a heart-rate spike:

* an incident is already open -> attach ONE `care_help` LINE step to it (no second incident);
* none is open -> open one, from a labelled `care_help` alert, and the usual ladder (LINE -> call) runs;
* repeats are ignored: once per incident, and not again within SAFEZONE_HELP_COOLDOWN_S after the last raise.

Detection is an explicit phrase list on the person's own words, identical for the scripted, OpenAI and realtime-voice
paths (the hook runs before the engine is chosen). It is not a clinical or emotional judgement: it can miss
help requests, and it ignores everyday uses of "fell", "help me", "emergency", "ambulance", ปวด and เจ็บ. Her words are never copied into the alert or the LINE
message: the family is told that she asked for help, and she still chooses whether to share the conversation.
"""
import os
import re
import sqlite3
from datetime import datetime, timezone

if __package__:
    from .ladder import service as incidents
else:
    from ladder import service as incidents

DEFAULT_COOLDOWN_S = 600
PENDING_MAX_S = 600
ALERT_KIND = 'care_help'
ALERT_MESSAGE = ('Care companion help request: she said something in the care companion that sounds like she needs help. '
                 'Her words are not shared unless she chooses to share the conversation.')

_EN = (
    r"\bneed(?:\s+(?:some|a bit of))?\s+help\b"
    r"|please\s+help(?:\s+me)?(?:\s+(?:please|now))?(?=\s*[!.,?]?\s*$|\s*[!.,])"
    r"|\bhelp\s+me(?:\s+(?:please|now))?(?=\s*[!.,?]?\s*$|\s*[!.,])"
    r"|\bhelp\s*[!]"
    r"|\bhelp\s*,"  # "help, I fell"
    r"|\bhelp\s+me\s+(?:get\s+)?(?:up|home)\b"
    r"|\bhelp\s+me\s+find\s+my\s+way\b"
    r"|\bcan(?:not|'?t)\s+breathe\b"
    r"|\bcan(?:not|'?t)\s+get\s+up\b"
    r"|\b(?:don'?t|do\s+not)\s+know\s+where\s+i\s+am\b"
    r"|\bchest\s+pain\b"
    r"|\bchest\s+hurts\b"
    r"|\bimmediate\s+danger\b"
    # Not bare "emergency" / "ambulance" ("what's the emergency number", "a film about an ambulance driver").
    r"|\b(?:it'?s|it\s+is|this\s+is|there'?s|there\s+is)\s+(?:an\s+)?emergency\b"
    r"|\b(?:call|need|get|send)\s+(?:an\s+|the\s+)?ambulance\b"
    r"|\bi(?:'?m|\s+am|\s+have\s+been|\s+got)\s+lost\b"
    # "I fell" / "I have fallen", but not "fell asleep", "fell in love", "fell for", "fell behind".
    r"|\bi(?:(?:'?ve|\s+have)\s+)?fallen(?!\s+(?:asleep|in\s+love|for|behind))\b"
    r"|\bi\s+fell(?!\s+(?:asleep|in\s+love|for|behind))\b"
    r"|\bi(?:'?m|\s+am)\s+hurt\b"
    r"|\bin\s+pain\b"
    r"|\bit\s+hurts(?!\s+when)\b"
    r"|\bbleeding\b"
)
# Explicit Thai phrases only: no bare ปวด / เจ็บ / ฉุกเฉิน / รถพยาบาล (ปวดเมื่อย, เจ็บใจ, "what's the emergency number").
# ล้ม is a fall, but not compounds like ล้มเหลว, ล้มเลิก, ล้มละลาย, ล้มหัวเราะ, ล้มป่วย.
# ปวด\S{0,6}มาก catches ปวดมาก / ปวดท้องมาก / ปวดหลังมาก, but not ปวดเมื่อย.
_TH = (
    r"ช่วยด้วย|ช่วยฉันด้วย|ต้องการความช่วยเหลือ|"
    r"ช่วยฉัน(?=\s*[!?,]?\s*$)|"
    r"หลงทาง|หลงแล้ว|ล้มแล้ว|ล้มลง|"
    r"ฉันล้ม|ล้ม(?!เหลว|เลิก|ละลาย|หัวเราะ|ป่วย|หมอน)|"
    r"ลุกไม่ขึ้น|ไม่รู้ว่าอยู่ที่ไหน|"
    r"เจ็บหน้าอก|เจ็บมาก|ปวดท้อง|ปวด(?!เมื่อย)\S{0,6}มาก|หายใจไม่ออก|เลือดออก|"
    r"เรียกรถพยาบาล|ต้องการรถพยาบาล|เรียกฉุกเฉิน"
)
_HELP = re.compile(_EN + '|' + _TH, re.I)
# "no pain", "not in pain", "don't need help", "ไม่เจ็บ": a negation just before the phrase cancels it.
_NEGATED = re.compile(
    r"(\b(no|not|never|without|don'?t|do not|didn'?t|doesn'?t|isn'?t|aren'?t|wasn'?t)\b[^.!?,\n]{0,14}|ไม่[^.!?,\n]{0,4})$", re.I)


def needs_help(text: str) -> bool:
    """True when the text contains a help or emergency phrase that is not negated right before it."""
    return any(not _NEGATED.search(text[max(0, m.start() - 20):m.start()]) for m in _HELP.finditer(text))


def cooldown_s() -> int:
    try:
        return max(0, min(86400, int(os.environ.get('SAFEZONE_HELP_COOLDOWN_S', DEFAULT_COOLDOWN_S))))
    except ValueError:
        return DEFAULT_COOLDOWN_S


def create_tables(db: sqlite3.Connection) -> None:
    db.execute('''CREATE TABLE IF NOT EXISTS care_help_state (
        patient_id TEXT PRIMARY KEY, last_raised_at TEXT, pending_since TEXT, last_incident_id INTEGER)''')


def _parse(value: str) -> datetime:
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(timezone.utc)


def _iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec='seconds')


def _save(db: sqlite3.Connection, patient_id: str, last: str | None, pending: str | None, incident_id: int | None) -> None:
    db.execute('''INSERT INTO care_help_state (patient_id, last_raised_at, pending_since, last_incident_id) VALUES (?, ?, ?, ?)
                  ON CONFLICT(patient_id) DO UPDATE SET last_raised_at=excluded.last_raised_at,
                  pending_since=excluded.pending_since, last_incident_id=excluded.last_incident_id''',
               (patient_id, last, pending, incident_id))


def request(db: sqlite3.Connection, patient_id: str, now: datetime) -> str:
    """Raise a care-help alert on the ladder. Returns 'opened', 'attached', 'exists', 'debounced' or 'pending'.

    'pending' means there is nowhere to hang the alert yet (no location reading, or the newest one already carries
    another alert): it is retried by retry_pending() on the next reading or incident poll, for up to PENDING_MAX_S.
    """
    create_tables(db)
    row = db.execute('SELECT * FROM care_help_state WHERE patient_id=?', (patient_id,)).fetchone()
    last = row['last_raised_at'] if row else None
    if last and (now - _parse(last)).total_seconds() < cooldown_s():
        return 'debounced'
    open_row = db.execute("SELECT * FROM incidents WHERE patient_id=? AND status='open'", (patient_id,)).fetchone()
    if open_row:
        opened_by_help = db.execute('SELECT 1 FROM alerts WHERE id=? AND kind=?', (open_row['alert_id'], ALERT_KIND)).fetchone()
        if opened_by_help or not incidents.attach_step(db, open_row['id'], incidents.CARE_HELP_STEP_KIND, now, incidents.CARE_HELP_NOTE):
            _save(db, patient_id, last, None, open_row['id'])
            return 'exists'
        _save(db, patient_id, _iso(now), None, open_row['id'])
        return 'attached'
    reading = db.execute('''SELECT g.id FROM gps_locations g WHERE g.patient_id=? AND julianday(g.timestamp) <= julianday(?)
                            AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.location_id=g.id)
                            ORDER BY julianday(g.timestamp) DESC, g.id DESC LIMIT 1''',
                         (patient_id, now.astimezone(timezone.utc).isoformat())).fetchone()
    newest = db.execute('''SELECT id FROM gps_locations WHERE patient_id=? AND julianday(timestamp) <= julianday(?)
                           ORDER BY julianday(timestamp) DESC, id DESC LIMIT 1''',
                        (patient_id, now.astimezone(timezone.utc).isoformat())).fetchone()
    if reading is None or newest is None or reading['id'] != newest['id']:
        # Only the newest reading may carry the alert, so the alert time and place match what she just said.
        since = row['pending_since'] if row and row['pending_since'] else _iso(now)
        _save(db, patient_id, last, since, row['last_incident_id'] if row else None)
        return 'pending'
    cur = db.execute('''INSERT INTO alerts (patient_id, location_id, timestamp, message, kind) VALUES (?, ?, ?, ?, ?)''',
                     (patient_id, reading['id'], now.astimezone(timezone.utc).isoformat(timespec='microseconds'),
                      ALERT_MESSAGE, ALERT_KIND))
    if cur.lastrowid is None:
        return 'pending'
    incident_id = incidents.open_incident(db, patient_id, cur.lastrowid, now, incidents.CARE_HELP_NOTE)
    if incident_id is None:
        raise RuntimeError('no open incident was expected here')
    _save(db, patient_id, _iso(now), None, incident_id)
    return 'opened'


def retry_pending(db: sqlite3.Connection, patient_id: str, now: datetime) -> str | None:
    """Called with the other ladder evaluations. Retries a help request that had nowhere to attach."""
    create_tables(db)
    row = db.execute('SELECT * FROM care_help_state WHERE patient_id=?', (patient_id,)).fetchone()
    if not row or not row['pending_since']:
        return None
    if (now - _parse(row['pending_since'])).total_seconds() > PENDING_MAX_S:
        _save(db, patient_id, row['last_raised_at'], None, row['last_incident_id'])
        return None
    return request(db, patient_id, now)
