from datetime import datetime, timezone
import sqlite3
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from backend.companion import register_companion

BASE = '/patients/p/companion'

@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)
    app = FastAPI(); register_companion(app, tmp_path / 'care.db')
    return TestClient(app)

def conversation(client, key, text, share=None):
    started = client.post(BASE + '/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': key}).json()
    result = client.post(f"{BASE}/sessions/{started['id']}/messages", json={'text': text, 'client_id': 'message'}).json()
    report = client.post(f"{BASE}/sessions/{started['id']}/report").json()
    if share is not None:
        report = client.post(f"{BASE}/reports/{report['id']}/share", json={'confirm': True, 'share_transcript': share}).json()
    return report, result['messages']

def test_full_history_requires_separate_consent_and_legacy_summary_sharing_stays_private(client):
    report, messages = conversation(client, 'private', 'I feel lonely.')
    route = f"{BASE}/reports/{report['id']}"
    assert client.get(route + '/conversation').status_code == 404
    legacy = client.post(route + '/share', json={'confirm': True}).json()
    assert legacy['shared_at'] and legacy['transcript_shared_at'] is None
    assert client.get(route + '/conversation').status_code == 403
    client.post(route + '/review')
    assert client.get(route + '/conversation').status_code == 403
    shared = client.post(route + '/share', json={'confirm': True, 'share_transcript': True}).json()
    assert shared['transcript_shared_at'] and shared['reviewed_at'] is None
    assert client.get(route + '/conversation').json() == {'name': 'Sai', 'messages': messages}
    assert [item['role'] for item in messages] == ['assistant', 'user', 'assistant']
    reviewed = client.post(route + '/review').json()
    assert client.post(route + '/share', json={'confirm': True, 'share_transcript': True}).json()['reviewed_at'] == reviewed['reviewed_at']
    again = client.post(route + '/share', json={'confirm': True}).json()
    assert again['transcript_shared_at'] == shared['transcript_shared_at']
    assert client.get(f"/patients/other/companion/reports/{report['id']}/conversation").status_code == 404
    # The normal list contains preview/evidence, not the full transcript.
    assert 'messages' not in client.get(BASE + '/reports').json()['reports'][0]

def test_daily_overview_uses_all_shared_reports_in_patient_day_not_history_page_or_assistant_words(client, monkeypatch):
    instant = datetime(2026, 11, 26, 18, tzinfo=timezone.utc)  # 01:00, Nov 27 Bangkok
    monkeypatch.setattr('backend.companion.now_utc', lambda: instant)
    first, _ = conversation(client, 'first', 'I did not sleep well.', False)
    instant = datetime(2026, 11, 27, 16, 59, tzinfo=timezone.utc)
    second, _ = conversation(client, 'second', 'I feel lonely. Please call Nam.', True)
    conversation(client, 'not-shared', 'I ate lunch.', None)
    instant = datetime(2026, 11, 27, 17, 1, tzinfo=timezone.utc)  # next patient day
    tomorrow, _ = conversation(client, 'tomorrow', 'I drank water today.', True)
    route = BASE + '/reports/overview?day=2026-11-27&tz=Asia%2FBangkok'
    overview = client.get(route).json()
    assert overview['session_count'] == 2 and overview['patient_turns'] == 2
    assert len(client.get(BASE + '/reports?limit=1').json()['reports']) == 1
    assert overview['unreviewed'] == 2
    assert [item['quote'] for item in overview['highlights']] == ['I feel lonely. Please call Nam.', 'I did not sleep well.']
    assert {item['report_id'] for item in overview['highlights']} == {first['id'], second['id']}
    assert overview['unknown'] == ['food', 'plans']
    assert overview['topics'] == ['sleep', 'mood', 'support']
    client.post(f"{BASE}/reports/{first['id']}/review")
    assert client.get(route).json()['unreviewed'] == 1
    default = client.get(BASE + '/reports/overview').json()
    assert default['date'] == '2026-11-28' and default['session_count'] == 1
    assert default['highlights'][0]['report_id'] == tomorrow['id']
    empty = client.get('/patients/other/companion/reports/overview?day=2026-11-27').json()
    assert empty['session_count'] == 0 and empty['highlights'] == []
    assert client.get(BASE + '/reports/overview?tz=invalid').status_code == 422
    assert client.get(BASE + '/reports/overview?day=invalid').status_code == 422

def test_existing_database_is_upgraded_without_broadening_old_consent(tmp_path):
    path = tmp_path / 'old.db'
    with sqlite3.connect(path) as db:
        db.execute('''CREATE TABLE companion_reports(id TEXT PRIMARY KEY, session_id TEXT NOT NULL,
            patient_id TEXT NOT NULL, source_id INTEGER NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL,
            shared_at TEXT, reviewed_at TEXT, UNIQUE(session_id,source_id))''')
    app = FastAPI(); register_companion(app, path)
    client = TestClient(app)
    report, _ = conversation(client, 'upgraded', 'ฉันรู้สึกเหงา', False)
    assert report['transcript_shared_at'] is None
    with sqlite3.connect(path) as db:
        assert 'transcript_shared_at' in [row[1] for row in db.execute('PRAGMA table_info(companion_reports)')]
    # Reopening an upgraded database remains safe and preserves reports.
    reopened = FastAPI(); register_companion(reopened, path)
    assert TestClient(reopened).get(BASE + '/reports').json()['reports'][0]['id'] == report['id']


def test_summary_only_share_hides_session_id_and_blocks_the_session_transcript(client):
    started = client.post(BASE + '/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': 'consent-1'}).json()
    sid = started['id']
    client.post(f"{BASE}/sessions/{sid}/messages", json={'text': 'My secret: I miss my husband terribly.', 'client_id': 'message'})
    # Mid-conversation, and after a report that has not been shared, the session still returns her words
    # (this is the patient's own chat).
    assert any('secret' in m['text'] for m in client.get(f'{BASE}/sessions/{sid}').json()['messages'])
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert 'session_id' not in report
    assert any('secret' in m['text'] for m in client.get(f'{BASE}/sessions/{sid}').json()['messages'])
    client.post(f"{BASE}/reports/{report['id']}/share", json={'confirm': True, 'share_transcript': False})
    listed = client.get(BASE + '/reports').json()['reports'][0]
    assert 'session_id' not in listed
    assert listed['id'] == report['id'] and listed['transcript_shared_at'] is None
    blocked = client.get(f'{BASE}/sessions/{sid}').json()
    assert blocked['messages'] == [] and 'secret' not in str(blocked['messages'])
    assert blocked['report']['id'] == report['id'] and 'session_id' not in blocked['report']
    assert client.get(f"{BASE}/reports/{report['id']}/conversation").status_code == 403
    shared = client.post(f"{BASE}/reports/{report['id']}/share", json={'confirm': True, 'share_transcript': True}).json()
    assert shared['transcript_shared_at'] and 'session_id' not in shared
    assert any('secret' in m['text'] for m in client.get(f'{BASE}/sessions/{sid}').json()['messages'])
    assert any('secret' in m['text'] for m in client.get(f"{BASE}/reports/{report['id']}/conversation").json()['messages'])
