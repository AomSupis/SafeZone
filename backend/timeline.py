"""Caregiver Timeline: one read-only, day-grouped list of what happened, built from tables that already exist.

GET /patients/{patient_id}/timeline?filter=all|alerts|chats&tz=Asia/Bangkok&before=<iso>&limit=

Included (all from the API's own SQLite file; the companion tables live there too):
* zone_exit / zone_entry: geofence crossings in risk_assessments (out-of-order readings never cross). An exit carries
  the state of its zone alert: open, handled (acknowledged) or found (closed by Found).
* signal_gap: two consecutive gps_locations further apart than the app's lost-signal limit (health_live, same rule
  as the frontend's staleLimitS, at the last running speed while paused) and at least 2 minutes of demo time.
* alert: heart-rate, care-help and (simulated) fall alerts (zone alerts are shown on their zone_exit), with the same open/handled/found state.
* incident: ladder steps after the first LINE wave: the (mock) call, replies, Found, and heart-rate or care-help
  waves that joined an incident that was already open (those have no alert row of their own).
* checkin: outing companion taps (set off, arrived, all OK, needs help, can't see her, home) and the missed check-in,
  not arrived and overdue moments, replayed from outings / outing_events with the rules in outings.py.
* chat: companion reports the person chose to share (shared_at set). One deterministic summary line from the
  report's keyword topics. Never the transcript, never her quoted words: the transcript stays behind
  GET .../companion/reports/{id}/conversation and its transcript_shared_at check.

Route detours: the usual route lives in the frontend demo data, so the backend stores no detour event. An alert of kind
route / detour / route_deviation, if one is ever stored, is listed as an Alerts-type row (never in the bell); the app
also derives detours from the live history itself (frontend/lib/timeline.ts, detourRows).

Left out: the "start" / "now" markers of the old walk-history screen, LINE deliveries per recipient, prompts sent
to the outing companion, and anything timestamped more than 5 minutes after the (demo) clock's now (B1).
"""
import json
import re
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException, Query

if __package__:
    from .clock import clock
    from .health_live import signal_stale_after_s
    from .outings import CHECKIN_GRACE, CLOSE_AFTER, parse
    from .outings import status as outing_status
else:
    from clock import clock
    from health_live import signal_stale_after_s
    from outings import CHECKIN_GRACE, CLOSE_AFTER, parse
    from outings import status as outing_status

FUTURE_SLACK = timedelta(minutes=5)  # POST /locations accepts readings up to 5 minutes ahead (B1); nothing later shows
SIGNAL_GAP_FLOOR = timedelta(minutes=2)  # shortest gap between readings the Timeline lists as "No signal" (demo time)

# Same wording as conversationTitle() in frontend/lib/care-overview.ts (the app renders the Thai one itself).
TOPIC_TITLE = {'sleep': 'Rest & sleep', 'food': 'Food & drink', 'mood': 'Feelings', 'plans': 'Daily life', 'support': 'Support'}
TOPIC_PHRASE = {'sleep': 'rest and sleep', 'food': 'food and drink', 'mood': 'feelings', 'plans': 'daily life', 'support': 'support'}
OUTING_TAPS = {'departed': 'Set off', 'arrived': 'Arrived', 'ok': 'All OK', 'need_help': 'Needs help',
               'cannot_see': "Can't see her", 'ended': 'Home safely', 'cancelled': 'Outing cancelled'}
RESPONSES = ('ok', 'need_help', 'cannot_see')
DETOUR_KINDS = ('route', 'detour', 'route_deviation')  # alert kinds the backend would store for a detour (none is written today)


def at_utc(value: str) -> datetime:
    return parse(value)


def ordered_topics(evidence):
    seen = []
    for item in evidence:
        for topic in item.get('topics', []):
            if topic not in seen:
                seen.append(topic)
    return seen


def conversation_title(topics):
    found = set(topics)
    if {'sleep', 'mood'} <= found:
        return 'Rest & company'
    if {'mood', 'support'} <= found:
        return 'Feelings & support'
    return TOPIC_TITLE[topics[0]] if topics else 'A little check-in'


def chat_summary(name, topics, turns):
    """One plain sentence from the keyword topics. No model call, no quoted words."""
    replies = f"{turns} {'reply' if turns == 1 else 'replies'}"
    if not topics:
        return f'{name} had a short check-in ({replies}).'
    phrases = [TOPIC_PHRASE[t] for t in topics]
    listed = phrases[0] if len(phrases) == 1 else ', '.join(phrases[:-1]) + ' and ' + phrases[-1]
    return f'{name} talked about {listed} ({replies}).'


def item(key, at, kind, title, detail='', state=None, **payload):
    return {'id': key, 'at': at, 'kind': kind, 'title': title, 'detail': detail, 'state': state, 'payload': payload}


def alert_state(alert, found_ats, found_alert_ids):
    if not alert['acknowledged_at']:
        return 'open'
    # mark_found stamps every open alert with the incident's found_at; a plain acknowledge does not.
    return 'found' if alert['id'] in found_alert_ids or alert['acknowledged_at'] in found_ats else 'handled'


def location_events(db, patient_id, alerts_by_location, states, incident_by_alert):
    out = []
    rows = db.execute('''SELECT r.location_id, r.timestamp, r.assessment_json, g.latitude, g.longitude
        FROM risk_assessments r JOIN gps_locations g ON g.id=r.location_id
        WHERE r.patient_id=? AND json_extract(r.assessment_json, '$.crossing') IN ('exit', 'entry')''', (patient_id,))
    for row in rows:
        result = json.loads(row['assessment_json'])
        zones = sorted(result.get('zones', []), key=lambda z: z.get('edge_distance_m', 0))
        zone = next((z['name'] for z in zones if z.get('state') == 'inside'), zones[0]['name'] if zones else None)
        place = {'location_id': row['location_id'], 'zone': zone, 'latitude': row['latitude'], 'longitude': row['longitude']}
        if result['crossing'] == 'entry':
            out.append(item(f"entry-{row['location_id']}", row['timestamp'], 'zone_entry', 'Back inside a safe zone',
                            zone or '', **place))
            continue
        alert = alerts_by_location.get(row['location_id'])
        state = states[alert['id']] if alert else None
        out.append(item(f"exit-{row['location_id']}", row['timestamp'], 'zone_exit', 'Left the safe zone',
                        f'Nearest zone: {zone}' if zone else '', state, **place,
                        alert_id=alert['id'] if alert else None,
                        incident_id=incident_by_alert.get(alert['id']) if alert else None))
    # Rows are derived when read, so the limit must not depend on the clock's speed alone: after a 20x walk, a pause
    # or a drop to 1x would turn every ordinary tick into "No signal". The console's signal-off is not stored, so a
    # gap needs at least SIGNAL_GAP_FLOOR (the 5-minute "Phone loses signal" window still shows). Never an incident.
    gap = max(SIGNAL_GAP_FLOOR.total_seconds(), signal_stale_after_s(clock.enabled, clock.gap_speed()))
    rows = db.execute('''SELECT id, timestamp, previous, previous_id FROM (
            SELECT id, timestamp, LAG(timestamp) OVER w AS previous, LAG(id) OVER w AS previous_id
            FROM gps_locations WHERE patient_id=? WINDOW w AS (ORDER BY julianday(timestamp), id))
        WHERE previous IS NOT NULL AND (julianday(timestamp) - julianday(previous)) * 86400 > ?''', (patient_id, gap))
    for row in rows:
        seconds = (at_utc(row['timestamp']) - at_utc(row['previous'])).total_seconds()
        minutes = max(1, round(seconds / 60))
        out.append(item(f"gap-{row['previous_id']}", row['previous'], 'signal_gap', f'No signal for {minutes} min',
                        'No location readings in this time', None, minutes=minutes,
                        resumed_at=row['timestamp'], location_id=row['previous_id']))
    return out


def alert_events(alerts, states, incident_by_alert):
    out = []
    for a in alerts:
        kind = a['kind'] or 'zone'
        if kind == 'zone':
            continue  # shown on its zone_exit
        if kind in DETOUR_KINDS:
            # A stored route-deviation alert, if one is ever written: an Alerts-type row, never in the bell.
            out.append(item(f"alert-{a['id']}", a['timestamp'], 'alert', 'Off her usual route', a['message'], states[a['id']],
                            alert_id=a['id'], alert_kind='detour', incident_id=incident_by_alert.get(a['id'])))
            continue
        if kind == 'fall_detected':
            title, detail = 'Possible fall (simulated)', a['message']
        else:
            title = 'Heart-rate alert (sample)' if kind == 'heart_rate' else 'Asked for help in the care companion'
            detail = a['message'] if kind == 'heart_rate' else 'Her words are not shared unless she shares the conversation.'
        out.append(item(f"alert-{a['id']}", a['timestamp'], 'alert', title, detail, states[a['id']],
                        alert_id=a['id'], alert_kind=kind, incident_id=incident_by_alert.get(a['id'])))
    return out


def incident_events(db, patient_id):
    out = []
    rows = db.execute('''SELECT s.id, s.incident_id, s.kind, s.at, s.delivery, s."by", i.status
        FROM incident_steps s JOIN incidents i ON i.id=s.incident_id
        WHERE i.patient_id=? AND s.kind IN ('call', 'reply', 'found', 'health', 'care_help', 'fall')''', (patient_id,))
    titles = {'call': 'Automated phone call', 'health': 'Heart-rate alert added (sample)',
              'care_help': 'Asked for help in the care companion', 'fall': 'Possible fall added (simulated)'}
    for s in rows:
        mock = s['delivery'] == 'mock'
        if s['kind'] == 'reply':
            # Acknowledging an alert in the app records a reply by 'dashboard'.
            title = 'Acknowledged in the app' if s['by'] == 'dashboard' else f"{s['by']} replied"
        elif s['kind'] == 'found':
            title = f"Found: closed by {s['by']}"
        else:
            title = titles[s['kind']]
        detail = '(mock, nothing was sent)' if mock else ''
        state = None
        if s['kind'] == 'found':
            state = 'found'
        elif s['kind'] in ('health', 'care_help', 'fall'):
            state = 'found' if s['status'] == 'found' else 'open'
        out.append(item(f"incident-{s['incident_id']}-{s['id']}", s['at'], 'incident', title, detail, state,
                        incident_id=s['incident_id'], step=s['kind'], by=s['by'], mock=mock))
    return out


def occurrence_window(outing, events, start):
    """(start, end with extensions, close) for one occurrence, keyed by its start."""
    length = parse(outing['end_utc']) - parse(outing['start_utc'])
    key = start.isoformat(timespec='seconds')
    extra = sum(int(e['note'] or 0) for e in events if e['occurrence_start'] == key and e['kind'] == 'extended')
    end = start + length + timedelta(minutes=extra)
    return end, end + CLOSE_AFTER


def outing_events(db, patient_id, now):
    out = []
    outings = [dict(r) for r in db.execute('SELECT * FROM outings WHERE patient_id=?', (patient_id,))]
    events = {}
    for e in db.execute('SELECT * FROM outing_events WHERE outing_id IN (SELECT id FROM outings WHERE patient_id=?) ORDER BY id',
                        (patient_id,)):
        events.setdefault(e['outing_id'], []).append(dict(e))
    for o in outings:
        mine_all = events.get(o['id'], [])
        about = {'outing_id': o['id'], 'outing_title': o['title'], 'place_name': o['place_name'],
                 'companion_name': o['companion_name']}
        st = outing_status(o, mine_all, now)
        live = st['phase'] in ('starting', 'at_destination', 'travelling', 'not_arrived', 'overdue')
        for e in mine_all:
            if e['kind'] not in OUTING_TAPS:
                continue
            state = None
            if e['kind'] in ('need_help', 'cannot_see'):
                current = live and st['help'] and st['last_response'] and st['last_response']['at'] == e['timestamp']
                state = 'open' if current else 'handled'
            by_gps = e['kind'] == 'arrived' and e['note'] == 'auto'
            out.append(item(f"outing-{o['id']}-{e['id']}", e['timestamp'], 'checkin', OUTING_TAPS[e['kind']],
                            f"{o['title']} · {o['place_name']}" + (' · seen by GPS' if by_gps else ''), state,
                            **about, event=e['kind'], by_gps=by_gps))
        if o['cancelled_at']:
            continue
        keys = {e['occurrence_start'] for e in mine_all} | {st['occurrence_start']}
        for key in sorted(keys):
            start = parse(key)
            if start > now:
                continue
            mine = sorted((e for e in mine_all if e['occurrence_start'] == key), key=lambda e: e['timestamp'])
            end, close = occurrence_window(o, mine_all, start)
            stops = [parse(e['timestamp']) for e in mine if e['kind'] in ('ended', 'cancelled')]
            stop = min([now, close] + stops)
            current = st['occurrence_start'] == key and live
            out.extend(_missed(o, mine, start, stop, about, current and st['checkin'], current and not st['help']))
            out.extend(_late(o, mine, stop, about, current and st['phase'] == 'not_arrived'))
            if end < stop and not any(t <= end for t in stops):
                out.append(item(f"overdue-{o['id']}-{key}", end.isoformat(), 'checkin', 'Not home by the planned end',
                                f"{o['title']} · {o['place_name']}", 'open' if current and st['phase'] == 'overdue' else 'handled',
                                **about, event='overdue'))
    return out


def _missed(o, mine, start, stop, about, checkin, may_be_open):
    """Replay outings.status' check-in rule: each wait that ran past its grace period without a reply is one miss."""
    interval = o['checkin_interval_min']
    if not interval:
        return []
    replies = sorted(parse(e['timestamp']) for e in mine
                     if e['kind'] in RESPONSES or (e['kind'] == 'arrived' and e['note'] == 'tap'))
    out, base = [], start
    while True:
        due = base + timedelta(minutes=interval)
        deadline = due + CHECKIN_GRACE
        later = [t for t in replies if t > base]
        nxt = later[0] if later else None
        if nxt is not None and nxt <= deadline:
            base = nxt
            continue
        if deadline >= stop:
            break
        due_at = due.isoformat(timespec='seconds')
        is_open = may_be_open and checkin and checkin['status'] == 'missed' and checkin['due_at'] == due_at
        out.append(item(f"missed-{o['id']}-{due_at}", deadline.isoformat(), 'checkin', 'Missed check-in',
                        f"{o['title']} · {o['place_name']}", 'open' if is_open else 'handled', **about, event='missed', due_at=due_at))
        if nxt is None or nxt >= stop:
            break
        base = nxt
    return out


def _late(o, mine, stop, about, is_open):
    """A departure whose travel time ran out before an arrival (outings.status phase not_arrived)."""
    out = []
    departures = [parse(e['timestamp']) for e in mine if e['kind'] == 'departed']
    arrivals = [parse(e['timestamp']) for e in mine if e['kind'] == 'arrived']
    for i, d in enumerate(departures):
        until = d + timedelta(minutes=o['travel_min'])
        following = departures[i + 1] if i + 1 < len(departures) else None
        arrived = any(d <= a <= until for a in arrivals)
        if arrived or until > stop or (following is not None and following <= until):
            continue
        last = following is None
        out.append(item(f"late-{o['id']}-{until.isoformat(timespec='seconds')}", until.isoformat(), 'checkin',
                        'Has not arrived yet', f"{o['title']} · {o['place_name']}",
                        'open' if is_open and last else 'handled', **about, event='late'))
    return out


def chat_events(db, patient_id):
    out = []
    for row in db.execute('''SELECT id, body, created_at, reviewed_at, transcript_shared_at FROM companion_reports
                             WHERE patient_id=? AND shared_at IS NOT NULL''', (patient_id,)):
        body = json.loads(row['body'])
        topics = ordered_topics(body.get('evidence', []))
        turns = body.get('patient_turns', 0)
        out.append(item(f"chat-{row['id']}", row['created_at'], 'chat', conversation_title(topics),
                        chat_summary(body.get('name', ''), topics, turns), None,
                        report_id=row['id'], name=body.get('name', ''), topics=topics, patient_turns=turns,
                        transcript_shared=bool(row['transcript_shared_at']), reviewed=bool(row['reviewed_at'])))
    return out


def known_patient(db, patient_id):
    tables = ('gps_locations', 'safe_zone_configs', 'places', 'alerts', 'incidents', 'outings', 'companion_sessions')
    return any(db.execute(f'SELECT 1 FROM {t} WHERE patient_id=? LIMIT 1', (patient_id,)).fetchone() for t in tables)


def build(db, patient_id, which, now):
    items = []
    if which != 'chats':
        alerts = [dict(r) for r in db.execute('SELECT * FROM alerts WHERE patient_id=?', (patient_id,))]
        found = db.execute("SELECT alert_id, found_at FROM incidents WHERE patient_id=? AND status='found'", (patient_id,)).fetchall()
        found_ats, found_ids = {r['found_at'] for r in found}, {r['alert_id'] for r in found}
        states = {a['id']: alert_state(a, found_ats, found_ids) for a in alerts}
        incident_by_alert = {r['alert_id']: r['id'] for r in db.execute('SELECT id, alert_id FROM incidents WHERE patient_id=?', (patient_id,))}
        by_location = {a['location_id']: a for a in alerts if (a['kind'] or 'zone') == 'zone'}
        items += location_events(db, patient_id, by_location, states, incident_by_alert)
        items += alert_events(alerts, states, incident_by_alert)
        items += incident_events(db, patient_id)
        items += outing_events(db, patient_id, now)
    if which != 'alerts':
        items += chat_events(db, patient_id)
    return items


def register_timeline(app, db_path):
    @contextmanager
    def database():
        db = sqlite3.connect(db_path, timeout=10)
        db.row_factory = sqlite3.Row
        try:
            yield db
        finally:
            db.close()

    @app.get('/patients/{patient_id}/timeline', tags=['Timeline'])
    def timeline(patient_id: str, which: Literal['all', 'alerts', 'chats'] = Query(default='all', alias='filter'), tz: str = 'Asia/Bangkok',
                 before: datetime | None = None, limit: int = Query(default=100, ge=1, le=500)):
        if not re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', patient_id):
            raise HTTPException(status_code=422, detail='Invalid patient ID')
        try:
            zone = ZoneInfo(tz)
        except (ZoneInfoNotFoundError, ValueError):
            raise HTTPException(status_code=422, detail='invalid_timezone') from None
        if before is not None and (before.tzinfo is None or before.utcoffset() is None):
            raise HTTPException(status_code=422, detail='before must include a timezone')
        now = clock.now()
        with database() as db:
            if not known_patient(db, patient_id):
                raise HTTPException(status_code=404, detail='No timeline for this patient')
            raw = build(db, patient_id, which, now)
        latest = now + FUTURE_SLACK
        rows = []
        for entry in raw:
            moment = at_utc(entry['at'])
            if moment > latest or (before is not None and moment >= before):
                continue
            rows.append((moment, entry))
        rows.sort(key=lambda pair: (pair[0], pair[1]['id']), reverse=True)
        page = rows[:limit]
        # Never split one instant across two pages: the next page starts strictly before the last one shown.
        while len(page) < len(rows) and rows[len(page)][0] == page[-1][0]:
            page.append(rows[len(page)])
        days = []
        for moment, entry in page:
            day = moment.astimezone(zone).date().isoformat()
            entry = {**entry, 'at': moment.isoformat(), 'day': day}
            if not days or days[-1]['date'] != day:
                days.append({'date': day, 'items': []})
            days[-1]['items'].append(entry)
        more = len(page) < len(rows)
        return {'patient_id': patient_id, 'timezone': tz, 'filter': which, 'days': days,
                'next_before': page[-1][0].isoformat() if more else None}
