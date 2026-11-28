import json
from email import policy
from email.parser import BytesParser
from urllib.error import HTTPError
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from backend.companion import register_companion
from backend.realtime_voice import create_call, session_config

BASE = '/patients/voice-demo/companion'
SDP = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
ORIGIN = {'origin': 'http://localhost:3000'}

@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-test-key')
    monkeypatch.setattr('backend.companion.create_call', lambda *args: (SDP, 'rtc_test'))
    monkeypatch.setattr('backend.companion.hang_up', lambda *args: None)
    def no_summary(*args): raise RuntimeError('AI summary offline in transport tests')
    monkeypatch.setattr('backend.companion.model_summary', no_summary)
    app = FastAPI(); register_companion(app, tmp_path / 'voice.db')
    return TestClient(app)

def start(client, key='voice'):
    return client.post(BASE + '/sessions', json={'name': 'Demo', 'language': 'th', 'client_id': key, 'online_consent': True, 'realtime': True})

def connect(client, sid, headers=ORIGIN):
    return client.post(f'{BASE}/sessions/{sid}/realtime/connect', json={'offer': SDP, 'language': 'th', 'consent': True}, headers=headers)

def test_realtime_requires_explicit_consent_key_and_local_origin(client, monkeypatch):
    assert client.post(BASE + '/sessions', json={'name': 'Demo', 'client_id': 'no-consent', 'realtime': True}).status_code == 422
    monkeypatch.delenv('OPENAI_API_KEY')
    assert not client.get(BASE + '/status').json()['realtime_available']
    assert start(client).status_code == 409
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-key')
    sid = start(client).json()['id']
    assert connect(client, sid, {}).status_code == 403
    assert connect(client, sid, {'origin': 'https://untrusted.example'}).status_code == 403
    assert client.post(f'{BASE}/sessions/{sid}/realtime/connect', headers=ORIGIN, json={'offer': SDP, 'consent': False}).status_code == 422
    assert client.post(f'{BASE}/sessions/{sid}/realtime/connect', headers=ORIGIN, json={'offer': 'bad offer', 'consent': True}).status_code == 422
    assert connect(client, sid).status_code == 200
    assert connect(client, sid).status_code == 409
    assert client.post(f'{BASE}/sessions/{sid}/messages', json={'text': 'Hello', 'client_id': 'm'}).json()['detail'] == 'use_realtime_voice'

def test_transcripts_are_ordered_idempotent_private_and_do_not_invent_patient_words(client):
    sid = start(client).json()['id']; call = connect(client, sid).json()
    path = f'{BASE}/sessions/{sid}/realtime'
    def save(item_id, role, text, position):
        return client.post(path + '/transcript', json={'connection_id': call['connection_id'], 'item_id': item_id, 'role': role, 'text': text, 'position': position})
    # ASR completion can arrive after the corresponding assistant turn.
    save('assistant', 'assistant', 'อยากเล่าเพิ่มไหมคะ', 2)
    save('user', 'user', 'ฉันรู้สึกเหงา', 1)
    result = save('user', 'user', 'ignored duplicate', 1).json()['messages']
    assert [m['role'] for m in result] == ['user', 'assistant']
    assert result[0]['text'] == 'ฉันรู้สึกเหงา'
    assert result[0]['engine'] == 'realtime_transcription'
    assert client.post(f'{BASE}/sessions/{sid}/report').json()['detail'] == 'stop_voice_first'
    assert client.post(path + '/stop').status_code == 200
    assert client.post(path + '/stop').status_code == 200
    report = client.post(f'{BASE}/sessions/{sid}/report').json()
    assert report['mode'] == 'realtime' and report['patient_turns'] == 1
    assert [e['quote'] for e in report['evidence']] == ['ฉันรู้สึกเหงา']
    assert client.get(BASE + '/reports').json()['reports'] == []
    assert save('new', 'user', 'late', 3).status_code == 409
    assert connect(client, sid).status_code == 409
    assert client.post(f'/patients/another/companion/sessions/{sid}/realtime/stop').status_code == 404
    assert client.post(f"{BASE}/sessions/{sid}/realtime/{'0'*32}/stop").status_code == 404

def test_transcripts_cannot_reference_another_conversation_or_system_role(client):
    first = start(client).json()['id']; call = connect(client, first).json()
    second = start(client, 'second').json()['id']
    data = {'connection_id': call['connection_id'], 'item_id': 'i', 'role': 'user', 'text': 'demo', 'position': 0}
    assert client.post(f'{BASE}/sessions/{second}/realtime/transcript', json=data).status_code == 404
    data['role'] = 'system'
    assert client.post(f'{BASE}/sessions/{first}/realtime/transcript', json=data).status_code == 422

def test_upstream_failure_does_not_connect_or_leak_error_contents(client, monkeypatch):
    from fastapi import HTTPException
    def fail(*args): raise HTTPException(502, 'voice_key_rejected')
    monkeypatch.setattr('backend.companion.create_call', fail)
    sid = start(client).json()['id']
    response = connect(client, sid)
    assert response.status_code == 502 and response.json()['detail'] == 'voice_key_rejected'
    monkeypatch.setattr('backend.companion.create_call', lambda *args: (SDP, 'rtc_ok'))
    assert connect(client, sid).status_code == 200

def test_call_adapter_uses_current_multipart_shape_and_keeps_key_server_side(monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-secret')
    captured = {}
    class Response:
        headers = {'Location': '/v1/realtime/calls/rtc_123'}
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def read(self, limit): return SDP.encode()
    def send(request, timeout):
        assert request.full_url == 'https://api.openai.com/v1/realtime/calls'
        assert request.headers['Authorization'] == 'Bearer fake-secret'
        content_type = request.get_header('Content-type')
        message = BytesParser(policy=policy.default).parsebytes(('Content-Type: ' + content_type + '\r\n\r\n').encode() + request.data)
        for part in message.iter_parts(): captured[part.get_param('name', header='content-disposition')] = part.get_payload(decode=True).decode()
        return Response()
    monkeypatch.setattr('backend.realtime_voice.urllib.request.urlopen', send)
    answer, call_id = create_call(SDP, 'th', 'patient-local')
    config = json.loads(captured['session'])
    assert config['type'] == 'realtime' and config['output_modalities'] == ['audio']
    assert config['audio']['input']['transcription']['language'] == 'th'
    assert config['audio']['input']['turn_detection']['eagerness'] == 'low'
    assert 'Thai' in config['instructions'] and 'human nurse' in config['instructions']
    assert 'fake-secret' not in json.dumps((answer, call_id, config))
    assert call_id == 'rtc_123'

@pytest.mark.parametrize('status,code', [(401, 'voice_key_rejected'), (429, 'voice_quota'), (400, 'voice_configuration'), (503, 'voice_unavailable')])
def test_provider_errors_are_sanitized(monkeypatch, status, code):
    from fastapi import HTTPException
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-key')
    def fail(*args, **kwargs): raise HTTPError('https://api.openai.com', status, 'private provider detail', {}, None)
    monkeypatch.setattr('backend.realtime_voice.urllib.request.urlopen', fail)
    with pytest.raises(HTTPException) as error: create_call(SDP, 'th', 'patient-local')
    assert error.value.detail == code
