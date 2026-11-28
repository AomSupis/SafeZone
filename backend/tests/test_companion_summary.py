import json
from io import BytesIO

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.companion import register_companion
from backend.companion_summary import model_summary

BASE = '/patients/summary-demo/companion'


def summary(message_id):
    insight = {'en': 'They reported poor sleep.', 'th': 'เจ้าตัวเล่าว่านอนไม่ค่อยหลับ', 'evidence_ids': [message_id]}
    return {'overall': insight, 'observations': [insight],
            'follow_up': [{'en': 'Ask what would help them rest.', 'th': 'ถามว่าอยากให้ช่วยเรื่องการพักผ่อนอย่างไร', 'evidence_ids': [message_id]}],
            'unknown': [{'en': 'Meals were not discussed.', 'th': 'ยังไม่ได้พูดคุยเรื่องอาหาร'}]}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-key')
    monkeypatch.setattr('backend.companion.model_reply', lambda *args: 'Would you like to tell me more?')
    def offline(*args, **kwargs): raise AssertionError('No external API calls in tests')
    monkeypatch.setattr('urllib.request.urlopen', offline)
    app = FastAPI()
    register_companion(app, tmp_path / 'summary.db')
    return TestClient(app)


def conversation(client, online=True):
    response = client.post(BASE + '/sessions', json={'name': 'Demo', 'language': 'th', 'client_id': 'start', 'online_consent': online})
    sid = response.json()['id']
    messages = client.post(f'{BASE}/sessions/{sid}/messages', json={
        'text': 'เมื่อคืนฉันนอนไม่ค่อยหลับ', 'language': 'th', 'client_id': 'first',
    }).json()['messages']
    return sid, next(m['id'] for m in messages if m['role'] == 'user')


def test_ai_report_is_saved_once_and_only_shared_report_is_visible(client, monkeypatch):
    sid, mid = conversation(client)
    calls = []
    def generate(transcript):
        calls.append(transcript)
        return summary(mid)
    monkeypatch.setattr('backend.companion.model_summary', generate)
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert report['analysis_mode'] == 'ai_summary'
    assert report['ai_summary_status'] == 'ready'
    assert report['ai_summary']['overall']['evidence_ids'] == [mid]
    assert report['evidence'][0]['quote'] == 'เมื่อคืนฉันนอนไม่ค่อยหลับ'
    assert client.post(f'{BASE}/sessions/{sid}/report').json()['id'] == report['id']
    assert len(calls) == 1
    route = f"{BASE}/reports/{report['id']}"
    assert client.get(route).status_code == 404
    client.post(route + '/share', json={'confirm': True, 'share_transcript': False})
    shared = client.get(route).json()
    assert shared['ai_summary'] == report['ai_summary']
    assert 'session_id' not in shared and 'messages' not in shared
    assert client.get(route + '/conversation').status_code == 403
    assert client.get(route.replace('summary-demo', 'someone-else')).status_code == 404


def test_failed_summary_keeps_evidence_and_can_be_retried_before_sharing(client, monkeypatch):
    sid, mid = conversation(client)
    def fail(*args): raise TimeoutError('must not leak provider details')
    monkeypatch.setattr('backend.companion.model_summary', fail)
    failed = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert failed['ai_summary_status'] == 'unavailable'
    assert failed['analysis_mode'] == 'evidence_summary'
    assert failed['evidence'][0]['message_id'] == mid
    assert 'must not leak' not in json.dumps(failed)
    monkeypatch.setattr('backend.companion.model_summary', lambda *args: summary(mid))
    retried = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert retried['id'] == failed['id'] and retried['ai_summary_status'] == 'ready'


def test_shared_fallback_is_not_silently_rewritten(client, monkeypatch):
    sid, mid = conversation(client)
    def fail(*args): raise TimeoutError()
    monkeypatch.setattr('backend.companion.model_summary', fail)
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    client.post(f"{BASE}/reports/{report['id']}/share", json={'confirm': True})
    monkeypatch.setattr('backend.companion.model_summary', lambda *args: pytest.fail('Shared report must stay stable'))
    assert client.post(f'{BASE}/sessions/{sid}/report').json()['ai_summary_status'] == 'unavailable'


def test_new_reply_during_generation_requires_a_fresh_summary(client, monkeypatch):
    sid, mid = conversation(client)
    def generate(*args):
        assert client.post(f'{BASE}/sessions/{sid}/messages', json={
            'text': 'I would also like some company.', 'client_id': 'late-reply',
        }).status_code == 200
        return summary(mid)
    monkeypatch.setattr('backend.companion.model_summary', generate)
    result = client.post(f'{BASE}/sessions/{sid}/report')
    assert result.status_code == 409 and result.json()['detail'] == 'conversation_changed'
    assert client.get(f'{BASE}/sessions/{sid}').json()['ended_at'] is None


def test_scripted_conversation_never_sends_a_summary_to_the_provider(client, monkeypatch):
    monkeypatch.setattr('backend.companion.model_summary', lambda *args: pytest.fail('No consent for online analysis'))
    sid, _ = conversation(client, online=False)
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert report['analysis_mode'] == 'evidence_summary'
    assert 'ai_summary' not in report and 'ai_summary_status' not in report


def response(body):
    return {'status': 'completed', 'output': [{'type': 'message', 'content': [
        {'type': 'output_text', 'text': json.dumps(body, ensure_ascii=False)}]}]}


def test_adapter_uses_structured_output_and_only_this_transcript(monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-key')
    captured = {}
    def send(request, timeout):
        captured.update(json.loads(request.data))
        assert request.full_url == 'https://api.openai.com/v1/responses'
        return BytesIO(json.dumps(response(summary(2))).encode())
    monkeypatch.setattr('backend.companion_summary.urllib.request.urlopen', send)
    result = model_summary([{'id': 1, 'role': 'assistant', 'text': 'How did you sleep?'},
                            {'id': 2, 'role': 'user', 'text': 'Poorly.', 'location': 'never-send-this'}])
    assert result == summary(2)
    assert captured['store'] is False and captured['text']['format']['strict'] is True
    assert 'never-send-this' not in json.dumps(captured)


@pytest.mark.parametrize('kind', ['assistant_evidence', 'invented_id', 'invalid_schema', 'incomplete', 'refusal'])
def test_adapter_rejects_unusable_or_unsupported_reports(monkeypatch, kind):
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-key')
    body = summary(2)
    if kind == 'assistant_evidence': body['overall']['evidence_ids'] = [1]
    if kind == 'invented_id': body['overall']['evidence_ids'] = [999]
    if kind == 'invalid_schema': body['risk_score'] = 0
    payload = response(body)
    if kind == 'incomplete': payload['status'] = 'incomplete'
    if kind == 'refusal': payload['output'][0]['content'] = [{'type': 'refusal', 'refusal': 'Cannot comply'}]
    monkeypatch.setattr('backend.companion_summary.urllib.request.urlopen', lambda *args, **kwargs: BytesIO(json.dumps(payload).encode()))
    with pytest.raises(ValueError):
        model_summary([{'id': 1, 'role': 'assistant', 'text': 'A question'}, {'id': 2, 'role': 'user', 'text': 'A reply'}])
