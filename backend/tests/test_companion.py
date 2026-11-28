from datetime import datetime, timezone
import json
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from backend.companion import register_companion, local_reply, model_reply


@pytest.fixture
def setup(tmp_path, monkeypatch):
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)
    app = FastAPI()
    register_companion(app, tmp_path / 'care.db')
    return TestClient(app), tmp_path


BASE = '/patients/p/companion'


def start(client, language='en', key='start', online=False):
    return client.post(BASE + '/sessions', json={'language': language, 'name': 'สาย', 'client_id': key, 'online_consent': online})


def send(client, sid, text, key='m1', language='en'):
    return client.post(f'{BASE}/sessions/{sid}/messages', json={'text': text, 'client_id': key, 'language': language})


def test_report_quotes_user_only_and_sharing_is_explicit(setup):
    client, path = setup
    sid = start(client).json()['id']
    assert start(client).json()['id'] == sid
    assert client.post(f'{BASE}/sessions/{sid}/report').status_code == 409
    first = send(client, sid, 'I did not sleep well.').json()
    assert 'go at your pace' not in first['messages'][-1]['text']  # Not treated as a refusal.
    assert send(client, sid, 'I did not sleep well.').json() == first
    send(client, sid, 'I feel tired, and would like Nam to call.', 'm2')
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert len(report['evidence']) == report['patient_turns'] == 2
    assert report['evidence'][0]['quote'] == 'I did not sleep well.'
    assert report['observations'][0]['topic'] == 'sleep'
    assert report['observations'][0]['count'] == 2
    assert report['unknown'] == ['food', 'plans']
    assert report['followup'] == 'review_support'
    assert 'risk_score' not in report and 'diagnosis' not in report
    assert client.get(BASE + '/reports').json() == {'reports': []}
    assert client.post(f"{BASE}/reports/{report['id']}/review").status_code == 404
    assert client.post(f"{BASE}/reports/{report['id']}/share", json={'confirm': False}).status_code == 422
    assert client.get(BASE + '/reports').json()['reports'] == []
    shared = client.post(f"{BASE}/reports/{report['id']}/share", json={'confirm': True}).json()
    assert shared['shared_at']
    assert client.get(BASE + '/reports').json()['reports'][0]['id'] == report['id']
    reviewed = client.post(f"{BASE}/reports/{report['id']}/review").json()
    assert reviewed['reviewed_at']
    assert client.post(f'{BASE}/sessions/{sid}/report').json()['id'] == report['id']
    assert send(client, sid, 'More text', 'm3').status_code == 409
    restored = client.get(f'{BASE}/sessions/{sid}').json()
    assert restored['report']['id'] == report['id']
    assert client.get(f'/patients/other/companion/sessions/{sid}').status_code == 404
    assert client.get('/patients/other/companion/reports').json()['reports'] == []
    app = FastAPI()
    register_companion(app, path / 'care.db')
    assert TestClient(app).get(BASE + '/reports').json()['reports'][0]['reviewed_at']


def test_thai_negative_self_report_is_not_fabricated_as_normal(setup):
    client, _ = setup
    sid = start(client, language='th').json()['id']
    result = send(client, sid, 'ฉันไม่ได้กินข้าว และรู้สึกเหงา', language='th')
    assert result.status_code == 200
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert report['evidence'][0]['quote'] == 'ฉันไม่ได้กินข้าว และรู้สึกเหงา'
    assert {fact['topic'] for fact in report['facts']} == {'food', 'mood'}
    assert report['followup'] == 'ask_preference'
    assert 'sleep' in report['unknown']
    assert client.post(f'{BASE}/sessions/{sid}/messages', json={'text': '  ', 'client_id': 'empty'}).status_code == 422


def test_proactive_quiet_hours_snooze_slots_and_disable(setup, monkeypatch):
    client, _ = setup
    instant = datetime(2026, 11, 27, 3, tzinfo=timezone.utc)  # 10:00 Bangkok
    monkeypatch.setattr('backend.companion.now_utc', lambda: instant)
    assert client.get(BASE + '/prompt').json()['due']
    client.post(BASE + '/prompt', json={'action': 'later'})
    assert not client.get(BASE + '/prompt').json()['due']
    instant = datetime(2026, 11, 27, 3, 31, tzinfo=timezone.utc)
    assert client.get(BASE + '/prompt').json()['due']
    client.post(BASE + '/prompt', json={'action': 'dismiss'})
    assert not client.get(BASE + '/prompt').json()['due']
    instant = datetime(2026, 11, 27, 8, 1, tzinfo=timezone.utc)  # afternoon slot
    assert client.get(BASE + '/prompt').json()['due']
    client.post(BASE + '/prompt', json={'action': 'accept'})
    assert not client.get(BASE + '/prompt').json()['due']
    instant = datetime(2026, 11, 27, 16, tzinfo=timezone.utc)  # quiet hours
    assert client.get(BASE + '/prompt').json()['quiet']
    assert not client.get(BASE + '/prompt').json()['due']
    assert client.put(BASE + '/preferences', json={'enabled': False}).status_code == 200
    instant = datetime(2026, 11, 28, 3, tzinfo=timezone.utc)
    assert not client.get(BASE + '/prompt').json()['due']
    assert client.put(BASE + '/preferences', json={'timezone': 'not-a-zone'}).status_code == 422
    assert client.put(BASE + '/preferences', json={'morning_hour': 17, 'afternoon_hour': 10}).status_code == 422


def test_online_requires_config_and_consent_no_silent_fallback(setup, monkeypatch):
    client, _ = setup
    assert not client.get(BASE + '/status').json()['online_available']
    assert start(client, online=True).status_code == 409
    monkeypatch.setenv('OPENAI_API_KEY', 'test-not-a-real-key')
    monkeypatch.setattr('backend.companion.model_reply', lambda history, lang: 'A warm model reply.')
    # Existing config does not opt a local conversation into sending data.
    local_sid = start(client, key='local').json()['id']
    assert send(client, local_sid, 'Hello').json()['messages'][-1]['engine'] == 'scripted'
    sid = start(client, online=True).json()['id']
    assert send(client, sid, 'Hello').json()['messages'][-1]['text'] == 'A warm model reply.'
    def unavailable(*args): raise TimeoutError('contains-sensitive-provider-details')
    monkeypatch.setattr('backend.companion.model_reply', unavailable)
    error = send(client, sid, 'new message', 'm2')
    assert error.status_code == 502 and error.json()['detail'] == 'model_unavailable'
    assert len(client.get(f'{BASE}/sessions/{sid}').json()['messages']) == 3


def test_openai_adapter_only_sends_this_conversation_and_does_not_store(monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'test-key')
    captured = {}
    class Response:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self): return json.dumps({'output': [{'type': 'message', 'content': [{'type': 'output_text', 'text': 'Hello there.'}]}]}).encode()
    def call(request, timeout):
        captured.update(json.loads(request.data))
        assert request.full_url == 'https://api.openai.com/v1/responses'
        return Response()
    monkeypatch.setattr('backend.companion.urllib.request.urlopen', call)
    assert model_reply([{'role': 'user', 'text': 'Hello', 'location': 'do-not-send'}], 'en') == 'Hello there.'
    assert captured['store'] is False
    assert captured['input'] == [{'role': 'user', 'content': 'Hello'}]


def test_refusal_and_help_responses_are_honest_about_family_alerts():
    refusal = local_reply([{'role': 'user', 'text': 'I would rather talk later.'}], 'en')
    assert 'finish for now' in refusal
    # "Please call Nam" is a support topic but not a help phrase: talk about the ability, do not claim we already alerted.
    named = local_reply([{'role': 'user', 'text': 'Please call Nam'}], 'en')
    assert 'I can let your care circle know' in named
    assert 'cannot contact' not in named and 'cannot call' not in named
    asked = local_reply([{'role': 'user', 'text': 'I need help'}], 'en')
    assert 'I have let your care circle know you asked for help' in asked
    danger = local_reply([{'role': 'user', 'text': "I can't breathe"}], 'en')
    assert 'I have also let your care circle know you asked for help' in danger
    assert 'cannot call' not in danger
    # Thai
    named_th = local_reply([{'role': 'user', 'text': 'อยากให้หนามโทรหา'}], 'th')
    assert 'สามารถแจ้งผู้ดูแล' in named_th
    asked_th = local_reply([{'role': 'user', 'text': 'ช่วยด้วย'}], 'th')
    assert 'ได้แจ้งผู้ดูแลของคุณแล้ว' in asked_th
    lonely = local_reply([{'role': 'user', 'text': 'I feel lonely'}], 'en')
    assert 'little more' in lonely and 'eat' not in lonely
    sleep = local_reply([{'role': 'user', 'text': 'I did not sleep well'}], 'en')
    assert 'quiet rest or a little company' in sleep
