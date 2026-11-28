"""Incident ladder operations and delivery dispatch.

Every state change goes through states.transition(). Notifiers are only called from dispatch_pending(),
outside the API's DB lock, so a slow real adapter (Sara's LINE client) cannot stall GPS ingestion.
"""
import sqlite3
from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import datetime, timedelta
from threading import Lock
from typing import TypedDict

from . import store
from .models import AlertMessage, Channel, DeliveryResult, Recipient
from .notifier import MockCallNotifier, MockLineNotifier, Notifiers, load_notifiers
from .states import Event, State, allowed_events, transition

notifiers = load_notifiers()
_dispatch_lock = Lock()

LINE_NOTE = 'LINE alert to the care circle'
CALL_NOTE = 'Automated phone call to the first contact'
MOCK_LINE = ' (mock, nothing was sent)'
MOCK_CALL = ' (mock, nothing was dialled)'


class DeliveryJSON(TypedDict):
    recipient_id: str
    recipient_name: str
    channel: str
    status: str
    detail: str
    provider_ref: str | None
    updated_at: str


class StepJSON(TypedDict):
    kind: str
    at: str
    delivery: str | None
    note: str
    by: str | None
    deliveries: list[DeliveryJSON]


class IncidentJSON(TypedDict):
    id: int
    patient_id: str
    alert_id: int
    status: str
    stage: str
    state: str
    opened_at: str
    found_at: str | None
    found_by: str | None
    call_due_at: str | None
    call_after_s: int
    mock: bool
    steps: list[StepJSON]
    allowed_actions: list[str]


def is_mock(n: Notifiers | None = None) -> bool:
    n = n or notifiers  # read the module global at call time, so a swapped notifier is seen
    return isinstance(n.line, MockLineNotifier) and isinstance(n.call, MockCallNotifier)


def _insert(db: sqlite3.Connection, sql: str, params: tuple[object, ...]) -> int:
    row_id = db.execute(sql, params).lastrowid
    if row_id is None:  # sqlite always sets it after INSERT; keeps the type checker honest
        raise RuntimeError('insert did not return a row id')
    return row_id


def _step(db: sqlite3.Connection, incident_id: int, kind: str, at: str, delivery: str | None, note: str,
          by: str | None = None) -> int:
    return _insert(db, 'INSERT INTO incident_steps (incident_id, kind, at, delivery, note, "by") VALUES (?, ?, ?, ?, ?, ?)',
                   (incident_id, kind, at, delivery, note, by))


def _delivery(db: sqlite3.Connection, incident_id: int, step_id: int, recipient: Recipient, channel: Channel, at: str) -> None:
    db.execute('''INSERT INTO incident_deliveries
                  (incident_id, step_id, recipient_id, recipient_name, channel, status, detail, created_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, 'pending', '', ?, ?)''',
               (incident_id, step_id, recipient.id, recipient.name, channel, at, at))


def _state(db: sqlite3.Connection, incident_id: int) -> State:
    return State(db.execute('SELECT state FROM incidents WHERE id=?', (incident_id,)).fetchone()['state'])


def open_incident(db: sqlite3.Connection, patient_id: str, alert_id: int, now: datetime,
                 note: str = LINE_NOTE) -> int | None:
    """Open an incident in LINE_SENT with one pending LINE delivery per recipient. None if one is already open."""
    if db.execute("SELECT 1 FROM incidents WHERE patient_id=? AND status='open'", (patient_id,)).fetchone():
        return None
    at = now.isoformat()
    incident_id = _insert(db, "INSERT INTO incidents (patient_id, alert_id, opened_at, status, state) VALUES (?, ?, ?, 'open', ?)",
                          (patient_id, alert_id, at, State.LINE_SENT.value))
    mock = isinstance(notifiers.line, MockLineNotifier)
    step_id = _step(db, incident_id, 'line', at, 'mock' if mock else None, note + (MOCK_LINE if mock else ''))
    for recipient in store.recipients(db, patient_id):
        if 'line' in recipient.channels:
            _delivery(db, incident_id, step_id, recipient, 'line', at)
    return incident_id


def open_for_exit(db: sqlite3.Connection, patient_id: str, alert_id: int, now: datetime) -> int | None:
    """Open a zone-exit incident. None if one is already open (later exits add alerts, not incidents)."""
    return open_incident(db, patient_id, alert_id, now, LINE_NOTE)


ZONE_EXIT_NOTE = 'LINE alert to the care circle: she left her safe zone'
ZONE_EXIT_STEP_KIND = 'zone_exit'
HEALTH_NOTE = 'LINE alert to the care circle: sample heart-rate alert, not from a real device'
HEALTH_STEP_KIND = 'health'
CARE_HELP_NOTE = 'LINE alert to the care circle: she asked for help in the care companion (her words are not shared)'
CARE_HELP_STEP_KIND = 'care_help'


def attach_step(db: sqlite3.Connection, incident_id: int, kind: str, now: datetime, note: str) -> bool:
    """Add a one-time extra step (with one LINE delivery per recipient) to an incident that is already open.

    Returns False if this incident already has a step of that kind (idempotent: one wave per kind per incident).
    Does not change ladder state, so the call timer keeps running from the original LINE step.
    """
    if db.execute("SELECT 1 FROM incident_steps WHERE incident_id=? AND kind=?", (incident_id, kind)).fetchone():
        return False
    at = now.isoformat()
    mock = isinstance(notifiers.line, MockLineNotifier)
    step_id = _step(db, incident_id, kind, at, 'mock' if mock else None, note)
    row = db.execute('SELECT patient_id FROM incidents WHERE id=?', (incident_id,)).fetchone()
    for recipient in store.recipients(db, row['patient_id']):
        if 'line' in recipient.channels:
            _delivery(db, incident_id, step_id, recipient, 'line', at)
    return True


def attach_health(db: sqlite3.Connection, incident_id: int, now: datetime, note: str) -> bool:
    """One-time sample heart-rate step on an open incident. See attach_step."""
    return attach_step(db, incident_id, HEALTH_STEP_KIND, now, note)


def attach_zone_exit(db: sqlite3.Connection, patient_id: str, now: datetime) -> bool:
    """A zone exit while another incident (heart rate or care-companion help) is already open: tell the care circle about the exit too.

    Attaches one `zone_exit` step with one LINE wave to the open incident: no second incident, and no second wave if the exit
    opened that incident itself or this incident already carries a zone-exit step. Returns True when a wave was queued.
    """
    row = db.execute("SELECT i.id, a.kind FROM incidents i LEFT JOIN alerts a ON a.id=i.alert_id WHERE i.patient_id=? AND i.status='open'",
                     (patient_id,)).fetchone()
    if row is None or (row['kind'] or 'zone') == 'zone':
        return False
    return attach_step(db, row['id'], ZONE_EXIT_STEP_KIND, now, ZONE_EXIT_NOTE)


def escalate_due(db: sqlite3.Connection, patient_id: str, now: datetime, call_after_s: int) -> list[int]:
    """CALL_TIMEOUT for every LINE_SENT incident whose reply window has passed. Call step at exactly line.at + window."""
    rows = db.execute("""SELECT i.id, s.at FROM incidents i JOIN incident_steps s ON s.incident_id=i.id AND s.kind='line'
                         WHERE i.patient_id=? AND i.status='open' AND i.state=?""", (patient_id, State.LINE_SENT.value)).fetchall()
    ids: list[int] = []
    for row in rows:
        due = datetime.fromisoformat(row['at']) + timedelta(seconds=call_after_s)
        if now < due:
            continue
        state = transition(State.LINE_SENT, Event.CALL_TIMEOUT)
        db.execute('UPDATE incidents SET state=? WHERE id=?', (state.value, row['id']))
        recipient = next((r for r in store.recipients(db, patient_id) if 'call' in r.channels), None)
        mock = isinstance(notifiers.call, MockCallNotifier)
        note = CALL_NOTE + (MOCK_CALL if mock else '') + ('' if recipient else ' (no phone contact)')
        at = due.isoformat()
        step_id = _step(db, row['id'], 'call', at, 'mock' if mock else None, note)
        if recipient:
            _delivery(db, row['id'], step_id, recipient, 'call', at)
        ids.append(row['id'])
    return ids


def reply(db: sqlite3.Connection, incident_id: int, by: str, now: datetime) -> None:
    """REPLY (raises IllegalTransition once found). One reply step per person."""
    state = transition(_state(db, incident_id), Event.REPLY)
    db.execute('UPDATE incidents SET state=? WHERE id=?', (state.value, incident_id))
    if not db.execute("SELECT 1 FROM incident_steps WHERE incident_id=? AND kind='reply' AND \"by\"=?", (incident_id, by)).fetchone():
        _step(db, incident_id, 'reply', now.isoformat(), None, f'{by} replied on LINE', by)


def mark_found(db: sqlite3.Connection, incident_id: int, by: str, now: datetime) -> None:
    """FOUND closes the incident and every alert up to now for everyone. Idempotent: a second call writes nothing."""
    row = db.execute('SELECT * FROM incidents WHERE id=?', (incident_id,)).fetchone()
    if State(row['state']) == State.FOUND:
        return
    state = transition(State(row['state']), Event.FOUND)
    at = now.isoformat()
    db.execute("UPDATE incidents SET state=?, status='found', found_at=?, found_by=? WHERE id=?", (state.value, at, by, incident_id))
    _step(db, incident_id, 'found', at, None, f'Found: closed for everyone by {by}', by)
    db.execute('''UPDATE alerts SET acknowledged_at=COALESCE(acknowledged_at, ?)
                  WHERE patient_id=? AND (id=? OR julianday(timestamp)<=julianday(?))''',
               (at, row['patient_id'], row['alert_id'], at))


def skip_reason(incident_status: str, incident_state: str, channel: str) -> str | None:
    """Why a still-pending delivery must not be sent any more, or None to send it."""
    if incident_status != 'open' or incident_state == State.FOUND.value:
        return 'not sent: the incident was closed (Found) first'
    if channel == 'call' and incident_state != State.CALLING.value:
        return 'not sent: someone replied before the call'
    return None


def dispatch_pending(connect: Callable[[], AbstractContextManager[sqlite3.Connection]], lock: Lock,
                     notifiers: Notifiers, now: Callable[[], datetime]) -> int:
    """Send every pending delivery: read under the lock, send outside it, write each result under it.

    Each delivery is re-checked just before sending, so one queued before a Found or a reply is marked
    'skipped' instead of being sent. Returns how many deliveries were settled (sent, failed or skipped).
    """
    with _dispatch_lock:
        with lock, connect() as db:
            ids = [r['id'] for r in db.execute("SELECT id FROM incident_deliveries WHERE status='pending' ORDER BY id")]
        settled = 0
        for delivery_id in ids:
            with lock, connect() as db:
                row = db.execute("""SELECT d.*, i.patient_id, i.status AS incident_status, i.state AS incident_state, s.note
                                    FROM incident_deliveries d JOIN incidents i ON i.id=d.incident_id
                                    JOIN incident_steps s ON s.id=d.step_id WHERE d.id=? AND d.status='pending'""",
                                 (delivery_id,)).fetchone()
                recipient = None if row is None else next(
                    (r for r in store.recipients(db, row['patient_id']) if r.id == row['recipient_id']), None)
            if row is None:
                continue  # settled by someone else meanwhile
            reason = skip_reason(row['incident_status'], row['incident_state'], row['channel'])
            try:
                if reason:
                    result = DeliveryResult('skipped', reason)
                elif recipient is None:
                    result = DeliveryResult('skipped', 'recipient no longer configured')
                else:
                    adapter = notifiers.line if row['channel'] == 'line' else notifiers.call
                    result = adapter.send(recipient, AlertMessage(row['incident_id'], row['patient_id'], row['channel'], row['note']))
            except Exception as exc:  # noqa: BLE001 - an adapter must never break the ladder; log the class, not the message
                result = DeliveryResult('failed', type(exc).__name__)
            with lock, connect() as db:
                db.execute("""UPDATE incident_deliveries SET status=?, detail=?, provider_ref=?, updated_at=?
                              WHERE id=? AND status='pending'""",
                           (result.status, result.detail, result.provider_ref, now().isoformat(), delivery_id))
                db.commit()
            settled += 1
        return settled


def _deliveries(db: sqlite3.Connection, step_id: int) -> list[DeliveryJSON]:
    rows = db.execute('''SELECT recipient_id, recipient_name, channel, status, detail, provider_ref, updated_at
                         FROM incident_deliveries WHERE step_id=? ORDER BY id''', (step_id,))
    return [DeliveryJSON(recipient_id=d['recipient_id'], recipient_name=d['recipient_name'], channel=d['channel'],
                         status=d['status'], detail=d['detail'], provider_ref=d['provider_ref'], updated_at=d['updated_at'])
            for d in rows]


def render(db: sqlite3.Connection, incident_row: sqlite3.Row, call_after_s: int) -> IncidentJSON:
    steps = [StepJSON(kind=r['kind'], at=r['at'], delivery=r['delivery'], note=r['note'], by=r['by'], deliveries=_deliveries(db, r['id']))
             for r in db.execute('SELECT id, kind, at, delivery, note, "by" FROM incident_steps WHERE incident_id=? ORDER BY at, id',
                                 (incident_row['id'],))]
    state = State(incident_row['state'])
    line = next(s for s in steps if s['kind'] == 'line')
    due = (datetime.fromisoformat(line['at']) + timedelta(seconds=call_after_s)).isoformat() if state == State.LINE_SENT else None
    return IncidentJSON(
        id=incident_row['id'], patient_id=incident_row['patient_id'], alert_id=incident_row['alert_id'],
        status=incident_row['status'], stage=state.value, state=state.value,
        opened_at=incident_row['opened_at'], found_at=incident_row['found_at'], found_by=incident_row['found_by'],
        call_due_at=due, call_after_s=call_after_s, mock=is_mock(), steps=steps,
        allowed_actions=[e.value for e in allowed_events(state) if e != Event.CALL_TIMEOUT],
    )
