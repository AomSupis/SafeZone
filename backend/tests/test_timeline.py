"""GET /patients/{id}/timeline: day grouping in the patient's timezone, filters, consent, and alert states.

No network: OPENAI_API_KEY is unset (the companion stays scripted), LINE pushes and urlopen fail the test if reached.
"""
import json
import os
import sqlite3
import urllib.request
from datetime import UTC, datetime, timedelta

import pytest

from backend.tests.test_api import client, configure  # noqa: F401  (fixture and helper)
from backend.tests.test_demo import demo  # noqa: F401  (fixture)

P = 'p'
TL = f'/patients/{P}/timeline'
COMPANION = f'/patients/{P}/companion'
UTC = UTC


@pytest.fixture(autouse=True)
def _offline(monkeypatch):
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)

    def refuse(*args, **kwargs):
        raise AssertionError('no network in timeline tests')
    monkeypatch.setattr(urllib.request, 'urlopen', refuse)
    from backend import line_notify
    monkeypatch.setattr(line_notify, 'push', refuse)


def jump(c, moment):
    assert c.post('/demo/clock', json={'to': moment.isoformat(), 'speed': 0}).status_code == 200


def reading(c, moment, lat=0.0, patient=P):
    r = c.post('/locations', json={'patient_id': patient, 'latitude': lat, 'longitude': 0,
                                   'timestamp': moment.isoformat(), 'accuracy_m': 8})
    assert r.status_code == 201, r.text


def chat(c, key, text, share=None):
    """A scripted conversation; share=None keeps it private, False shares the summary only, True the transcript too."""
    sid = c.post(COMPANION + '/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': key}).json()['id']
    assert c.post(f'{COMPANION}/sessions/{sid}/messages', json={'text': text, 'client_id': 'm1'}).status_code == 200
    report = c.post(f'{COMPANION}/sessions/{sid}/report').json()
    if share is not None:
        report = c.post(f"{COMPANION}/reports/{report['id']}/share", json={'confirm': True, 'share_transcript': share}).json()
    return report


def timeline(c, **params):
    r = c.get(TL, params=params)
    assert r.status_code == 200, r.text
    return r.json()


def flat(body):
    return [entry for day in body['days'] for entry in day['items']]


def kinds_by_day(body):
    return {day['date']: [entry['kind'] for entry in day['items']] for day in body['days']}


def test_items_group_by_the_patients_day_and_the_chips_filter_them(demo):
    configure(demo)
    late_evening = datetime(2026, 11, 27, 16, 50, tzinfo=UTC)  # 23:50 in Bangkok
    jump(demo, late_evening)
    reading(demo, late_evening)
    reading(demo, late_evening + timedelta(minutes=5), lat=.002)  # 23:55 Bangkok: left the zone
    jump(demo, late_evening + timedelta(minutes=8))
    same_day = chat(demo, 'evening', 'I feel lonely tonight.', share=False)  # 23:58 Bangkok
    jump(demo, datetime(2026, 11, 27, 17, 10, tzinfo=UTC))  # 00:10 on the 28th in Bangkok, still the 27th in UTC
    next_day = chat(demo, 'midnight', 'I did not sleep well.', share=True)

    body = timeline(demo)
    assert body['timezone'] == 'Asia/Bangkok' and body['filter'] == 'all' and body['next_before'] is None
    assert [day['date'] for day in body['days']] == ['2026-11-28', '2026-11-27']  # newest first
    days = kinds_by_day(body)
    assert days['2026-11-28'] == ['chat']
    assert 'zone_exit' in days['2026-11-27'] and 'chat' in days['2026-11-27']
    assert days['2026-11-27'].index('chat') < days['2026-11-27'].index('zone_exit')  # newest first inside a day too
    assert {e['payload']['report_id'] for e in flat(body) if e['kind'] == 'chat'} == {same_day['id'], next_day['id']}
    exit_item = next(e for e in flat(body) if e['kind'] == 'zone_exit')
    assert exit_item['day'] == '2026-11-27' and exit_item['at'] == '2026-11-27T16:55:00+00:00'
    assert exit_item['payload']['zone'] == 'Home' and exit_item['state'] == 'open'
    # Five minutes between readings is a lost signal on the demo clock (same rule as the app's "may be old").
    assert 'signal_gap' in days['2026-11-27']

    alerts_only = timeline(demo, filter='alerts')
    assert alerts_only['filter'] == 'alerts'
    assert 'chat' not in {e['kind'] for e in flat(alerts_only)} and 'zone_exit' in {e['kind'] for e in flat(alerts_only)}
    chats_only = timeline(demo, filter='chats')
    assert {e['kind'] for e in flat(chats_only)} == {'chat'} and len(flat(chats_only)) == 2

    # The same instants on a UTC calendar land on one day: the grouping follows the tz asked for.
    assert [day['date'] for day in timeline(demo, tz='UTC')['days']] == ['2026-11-27']


def test_only_shared_reports_appear_and_never_with_the_transcript(demo):
    jump(demo, datetime(2026, 11, 28, 3, tzinfo=UTC))
    private = chat(demo, 'private', 'Secret words about my sister.')
    summary = chat(demo, 'summary', 'I ate lunch with Nam.', share=False)
    full = chat(demo, 'full', 'I feel happy today.', share=True)

    body = timeline(demo, filter='chats')
    items = flat(body)
    assert {e['payload']['report_id'] for e in items} == {summary['id'], full['id']}
    shared = {e['payload']['report_id']: e['payload']['transcript_shared'] for e in items}
    assert shared == {summary['id']: False, full['id']: True}
    text = json.dumps(body, ensure_ascii=False)
    assert private['id'] not in text and 'Secret words' not in text
    # Summary only: no messages, no evidence, not even her quoted replies.
    assert 'messages' not in text and 'evidence' not in text and 'quote' not in text
    assert 'I ate lunch with Nam' not in text and 'I feel happy today' not in text
    assert 'Hello, Sai' not in text  # the assistant's greeting is transcript text too

    route = COMPANION + '/reports/{}/conversation'
    assert demo.get(route.format(summary['id'])).status_code == 403
    assert demo.get(route.format(private['id'])).status_code == 404
    opened = demo.get(route.format(full['id']))
    assert opened.status_code == 200 and [m['role'] for m in opened.json()['messages']] == ['assistant', 'user', 'assistant']


def test_the_chat_line_is_a_deterministic_summary_from_the_topics(demo):
    jump(demo, datetime(2026, 11, 28, 3, tzinfo=UTC))
    chat(demo, 'a', 'I did not sleep well and I feel lonely.', share=False)
    first = flat(timeline(demo, filter='chats'))[0]
    assert first['title'] == 'Rest & company'
    assert first['detail'] == 'Sai talked about rest and sleep and feelings (1 reply).'
    assert first['payload']['topics'] == ['sleep', 'mood'] and first['payload']['patient_turns'] == 1
    assert first['payload']['name'] == 'Sai' and first['payload']['reviewed'] is False
    assert flat(timeline(demo, filter='chats'))[0] == first  # same input, same line
    # "Mark as read" on the Timeline uses the existing review route; the row then says reviewed.
    assert demo.post(f"{COMPANION}/reports/{first['payload']['report_id']}/review").status_code == 200
    assert flat(timeline(demo, filter='chats'))[0]['payload']['reviewed'] is True

    chat(demo, 'b', 'Hmm.', share=False)
    plain = next(e for e in flat(timeline(demo, filter='chats')) if e['id'] != first['id'])
    assert plain['title'] == 'A little check-in' and plain['detail'] == 'Sai had a short check-in (1 reply).'


def test_open_then_handled_then_found_alerts(demo):
    configure(demo)
    start = datetime(2026, 11, 28, 2, tzinfo=UTC)
    jump(demo, start)
    reading(demo, start - timedelta(minutes=2))
    reading(demo, start - timedelta(minutes=1), lat=.002)
    exit_item = next(e for e in flat(timeline(demo)) if e['kind'] == 'zone_exit')
    assert exit_item['state'] == 'open' and exit_item['payload']['incident_id'] is not None

    alert_id = exit_item['payload']['alert_id']
    assert demo.post(f'/patients/{P}/alerts/{alert_id}/acknowledge').status_code == 200
    items = flat(timeline(demo))
    assert next(e for e in items if e['kind'] == 'zone_exit')['state'] == 'handled'
    assert any(e['kind'] == 'incident' and e['payload']['step'] == 'reply' and e['title'] == 'Acknowledged in the app' for e in items)

    incident_id = exit_item['payload']['incident_id']
    jump(demo, start + timedelta(minutes=3))
    assert demo.post(f'/patients/{P}/incidents/{incident_id}/found', json={'by': 'Nok'}).status_code == 200
    items = flat(timeline(demo))
    assert next(e for e in items if e['kind'] == 'zone_exit')['state'] == 'found'
    found = next(e for e in items if e['kind'] == 'incident' and e['payload']['step'] == 'found')
    assert found['state'] == 'found' and found['title'] == 'Found: closed by Nok'


def test_care_help_and_heart_rate_alerts_carry_their_state(demo):
    configure(demo)
    start = datetime(2026, 11, 28, 2, tzinfo=UTC)
    jump(demo, start)
    reading(demo, start - timedelta(seconds=2))
    chat(demo, 'help', 'Please help me.')  # a help phrase raises care help on the ladder; the chat stays private
    items = flat(timeline(demo))
    help_item = next(e for e in items if e['kind'] == 'alert')
    assert help_item['payload']['alert_kind'] == 'care_help' and help_item['state'] == 'open'
    assert 'Please help me' not in json.dumps(items) and not any(e['kind'] == 'chat' for e in items)

    # A heart-rate alert row as health_alert.evaluate writes it, closed by Found together with the help incident.
    with sqlite3.connect(os.environ['GPS_DB_PATH']) as db:
        location = db.execute("SELECT MAX(id) FROM gps_locations").fetchone()[0]
    reading(demo, start - timedelta(seconds=1))
    with sqlite3.connect(os.environ['GPS_DB_PATH']) as db:
        newest = db.execute("SELECT MAX(id) FROM gps_locations").fetchone()[0]
        assert newest != location
        db.execute("INSERT INTO alerts (patient_id, location_id, timestamp, message, kind) VALUES (?, ?, ?, ?, 'heart_rate')",
                   (P, newest, (start - timedelta(seconds=1)).isoformat(), 'Sample heart-rate alert: 131 bpm. Not from a real device.'))
    hr = next(e for e in flat(timeline(demo)) if e['payload'].get('alert_kind') == 'heart_rate')
    assert hr['state'] == 'open' and hr['title'] == 'Heart-rate alert (sample)'

    jump(demo, start + timedelta(minutes=1))
    assert demo.post(f"/patients/{P}/incidents/{help_item['payload']['incident_id']}/found", json={'by': 'Nam'}).status_code == 200
    states = {e['payload']['alert_kind']: e['state'] for e in flat(timeline(demo)) if e['kind'] == 'alert'}
    assert states == {'care_help': 'found', 'heart_rate': 'found'}


def test_outing_taps_and_missed_or_late_moments(demo):
    from backend.tests.test_outings import DAY, outing_body
    configure(demo)
    o = demo.post(f'/patients/{P}/outings', json=outing_body(checkin_interval_min=30, travel_min=30)).json()

    def tap(action, hhmm):
        assert demo.post(f"/checkin/{o['companion_token']}", json={'action': action, 'at': f'{DAY}T{hhmm}:00Z'}).status_code == 200

    jump(demo, datetime.fromisoformat(f'{DAY}T11:00:00+00:00'))
    tap('depart', '11:10')  # 30 minutes to get there, no arrival in time: "has not arrived yet" at 11:40
    tap('arrived', '12:05')
    jump(demo, datetime.fromisoformat(f'{DAY}T12:50:00+00:00'))  # next check-in was due 12:35, missed after the 10-minute grace
    items = [e for e in flat(timeline(demo, filter='alerts')) if e['kind'] == 'checkin']
    events = {e['payload']['event']: e for e in items}
    assert set(events) == {'departed', 'arrived', 'late', 'missed'}
    assert events['late']['at'] == f'{DAY}T11:40:00+00:00' and events['late']['state'] == 'handled'
    assert events['missed']['state'] == 'open' and events['missed']['payload']['due_at'] == f'{DAY}T12:35:00+00:00'
    assert events['missed']['at'] == f'{DAY}T12:45:00+00:00'
    assert events['arrived']['payload']['companion_name'] == 'Priya'

    tap('ok', '12:55')
    jump(demo, datetime.fromisoformat(f'{DAY}T13:00:00+00:00'))
    items = [e for e in flat(timeline(demo)) if e['kind'] == 'checkin']
    assert [e['state'] for e in items if e['payload']['event'] == 'missed'] == ['handled']
    assert any(e['payload']['event'] == 'ok' and e['title'] == 'All OK' for e in items)

    tap('need_help', '13:05')
    jump(demo, datetime.fromisoformat(f'{DAY}T13:06:00+00:00'))
    need = next(e for e in flat(timeline(demo)) if e['payload'].get('event') == 'need_help')
    assert need['state'] == 'open'
    tap('ok', '13:10')
    jump(demo, datetime.fromisoformat(f'{DAY}T13:11:00+00:00'))
    assert next(e for e in flat(timeline(demo)) if e['payload'].get('event') == 'need_help')['state'] == 'handled'


def test_pausing_or_slowing_the_clock_does_not_turn_walk_ticks_into_signal_gaps(demo):
    """Item 1: 20 s ticks of a 20x walk stay ticks after a pause or a drop to 1x; a deliberate 5-minute off is one row."""
    configure(demo)
    start = datetime(2026, 11, 27, 9, 0, tzinfo=UTC)
    jump(demo, start + timedelta(minutes=6))
    for i in range(16):
        reading(demo, start + timedelta(seconds=20 * i))

    def gaps():
        return [e for e in flat(timeline(demo)) if e['kind'] == 'signal_gap']

    assert demo.post('/demo/clock', json={'speed': 20}).status_code == 200
    assert gaps() == []
    assert demo.post('/demo/clock', json={'speed': 0}).json()['last_speed'] == 20
    assert gaps() == []
    assert demo.get(f'/patients/{P}/health/live').json()['stale'] is False  # a pause does not age the last fix
    assert demo.post('/demo/clock', json={'speed': 1}).status_code == 200
    assert gaps() == []

    # "Phone loses signal": 5 demo minutes with no readings, then the walk carries on.
    back = start + timedelta(seconds=300 + 300)
    jump(demo, back + timedelta(minutes=6))
    for i in range(5):
        reading(demo, back + timedelta(seconds=20 * i))
    for speed in (20, 0, 1):
        assert demo.post('/demo/clock', json={'speed': speed}).status_code == 200
        rows = gaps()
        assert len(rows) == 1 and rows[0]['title'] == 'No signal for 5 min', (speed, rows)
    # A derived gap is history only: no alert, no incident (LINE pushes fail this test if reached).
    assert demo.get(f'/patients/{P}/alerts').json() == []
    assert demo.get(f'/patients/{P}/incidents').json() == []


def test_paging_with_before_and_the_future_guard(demo):
    configure(demo)
    now = datetime(2026, 11, 28, 2, tzinfo=UTC)
    jump(demo, now)
    for minutes in (30, 20, 10):
        jump(demo, now - timedelta(minutes=minutes))
        chat(demo, f'c{minutes}', 'I ate lunch.', share=False)
    jump(demo, now)
    first = timeline(demo, limit=2)
    assert len(flat(first)) == 2 and first['next_before'] is not None
    rest = timeline(demo, limit=2, before=first['next_before'])
    assert len(flat(rest)) == 1 and rest['next_before'] is None
    assert {e['id'] for e in flat(first)}.isdisjoint({e['id'] for e in flat(rest)})

    # Rows stamped later than the (demo) clock's now + 5 minutes never show; up to 5 minutes ahead is allowed (B1).
    reading(demo, now + timedelta(minutes=4))
    with sqlite3.connect(os.environ['GPS_DB_PATH']) as db:
        location = db.execute("SELECT MAX(id) FROM gps_locations").fetchone()[0]
        db.execute("INSERT INTO alerts (patient_id, location_id, timestamp, message, kind) VALUES (?, ?, ?, ?, 'heart_rate')",
                   (P, location, (now + timedelta(days=1)).isoformat(), 'Sample heart-rate alert: 140 bpm.'))
    assert not any(e['kind'] == 'alert' for e in flat(timeline(demo)))
    jump(demo, now + timedelta(days=1))
    assert any(e['kind'] == 'alert' for e in flat(timeline(demo)))


def test_unknown_patient_bad_filter_and_bad_timezone(client):  # noqa: F811
    assert client.get('/patients/nobody/timeline').status_code == 404
    assert client.get('/patients/bad.id/timeline').status_code == 422
    configure(client)  # a patient with only safe zones is known: an empty timeline, not a 404
    assert client.get(TL).json()['days'] == []
    assert client.get(TL, params={'filter': 'photos'}).status_code == 422
    assert client.get(TL, params={'tz': 'Mars/Olympus'}).status_code == 422
    assert client.get(TL, params={'before': '2026-11-28T10:00:00'}).status_code == 422  # needs a timezone
    assert client.get(TL, params={'limit': 0}).status_code == 422


def test_a_stored_route_detour_alert_is_an_alerts_type_row(client):
    """R3 item 2: the backend writes no detour today; one stored with kind route/detour still lists on the Timeline."""
    import sqlite3
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc)
    assert client.post('/locations', json=dict(patient_id='p', latitude=0, longitude=0, timestamp=now.isoformat(),
                                               accuracy_m=5, scenario='normal')).status_code == 201
    location_id = client.get('/patients/p/history?limit=1').json()[0]['id']
    from backend import main
    db = sqlite3.connect(main.DB_PATH)
    db.execute("INSERT INTO alerts (patient_id, location_id, timestamp, message, kind) VALUES ('p', ?, ?, 'She is off the usual route.', 'detour')",
               (location_id, now.isoformat(timespec='microseconds')))
    db.commit(); db.close()
    for which in ('all', 'alerts'):
        rows = [i for d in client.get(f'/patients/p/timeline?filter={which}').json()['days'] for i in d['items']]
        detours = [i for i in rows if i['payload'].get('alert_kind') == 'detour']
        assert len(detours) == 1 and detours[0]['kind'] == 'alert' and detours[0]['title'] == 'Off her usual route'
    assert client.get('/patients/p/timeline?filter=chats').json()['days'] == []


def test_demo_seed_chats_are_benign_shared_and_idempotent(demo):
    """Item 2: the demo console's seed (frontend/lib/demo/seed.ts) through the real API: three shared Chats rows, one
    with its transcript, no alert or incident from the seeded words, and a second run adds nothing."""
    import re
    from pathlib import Path
    src = (Path(__file__).resolve().parents[2] / 'frontend/lib/demo/seed.ts').read_text()
    chats = re.findall(r"\{ key: '(seed-chat-[\w-]+)', text: '([^']+)', shareTranscript: (true|false) \}", src)
    assert len(chats) == 3
    configure(demo)

    def run_seed():
        if demo.get(COMPANION + '/reports').json()['reports']:
            return
        for key, text, share in chats:
            sid = demo.post(COMPANION + '/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': key}).json()['id']
            assert demo.post(f'{COMPANION}/sessions/{sid}/messages', json={'text': text, 'client_id': key + '-m1'}).status_code == 200
            rid = demo.post(f'{COMPANION}/sessions/{sid}/report').json()['id']
            demo.post(f'{COMPANION}/reports/{rid}/share', json={'confirm': True, 'share_transcript': share == 'true'})

    run_seed()
    run_seed()
    reports = demo.get(COMPANION + '/reports').json()['reports']
    assert len(reports) == 3
    rows = [e for e in flat(timeline(demo, filter='chats')) if e['kind'] == 'chat']
    assert len(rows) == 3
    assert demo.get(f'/patients/{P}/alerts').json() == []
    assert demo.get(f'/patients/{P}/incidents').json() == []


def test_companion_quick_phrases_are_benign(demo):
    """Item 3: the typed quick phrases (frontend/lib/companion.ts, EN and TH) never open a help alert when tapped."""
    import re
    from pathlib import Path
    src = (Path(__file__).resolve().parents[2] / 'frontend/lib/companion.ts').read_text()
    phrases = [p for block in re.findall(r"quick: \[([^\]]+)\]", src) for p in re.findall(r"'([^']+)'", block)]
    assert len(phrases) == 6
    configure(demo)
    for i, text in enumerate(phrases):
        sid = demo.post(COMPANION + '/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': f'quick{i}'}).json()['id']
        assert demo.post(f'{COMPANION}/sessions/{sid}/messages', json={'text': text, 'client_id': 'm1'}).status_code == 200
    assert demo.get(f'/patients/{P}/alerts').json() == []
    assert demo.get(f'/patients/{P}/incidents').json() == []
