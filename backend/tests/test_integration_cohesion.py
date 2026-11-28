"""Lucas's check-ins and companion share the API's demo clock and its SAFEZONE_CORS_ORIGINS rule."""
from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.checkins import register_checkins
from backend.clock import clock
from backend.companion import register_companion

DEMO_AT = datetime(2030, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
SDP = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'


@pytest.fixture
def demo_clock():
    clock.enabled = True
    clock.reset()
    clock.set(to=DEMO_AT, speed=0.0)  # frozen, so timestamps are exact
    yield
    clock.enabled = False
    clock.reset()


def test_checkin_posts_and_comments_use_the_demo_clock(tmp_path, monkeypatch, demo_clock):
    monkeypatch.setenv('CHECKIN_MEDIA_PATH', str(tmp_path / 'media'))
    app = FastAPI()
    register_checkins(app, tmp_path / 't.db')
    client = TestClient(app)
    post = client.post('/patients/p/checkins', data=dict(author_name='Nok', author_role='caregiver', client_id='a', text='hi')).json()
    assert post['created_at'].startswith('2030-01-02T03:04:05')
    comment = client.post(f"/patients/p/checkins/{post['id']}/comments",
                          json=dict(author_name='Nam', author_role='caregiver', client_id='c', text='ok')).json()
    assert comment['created_at'].startswith('2030-01-02T03:04:05')


def test_companion_messages_use_the_demo_clock(tmp_path, demo_clock):
    app = FastAPI()
    register_companion(app, tmp_path / 'c.db')
    client = TestClient(app)
    session = client.post('/patients/p/companion/sessions', json={'name': 'Sai', 'language': 'en', 'client_id': 's1'}).json()
    assert session['messages'][0]['created_at'].startswith('2030-01-02T03:04:05')


def test_realtime_voice_origin_follows_safezone_cors_origins(tmp_path, monkeypatch):
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-test-key')  # never used: create_call is stubbed
    monkeypatch.setattr('backend.companion.create_call', lambda *args: (SDP, 'rtc_test'))
    monkeypatch.setattr('backend.companion.hang_up', lambda *args: None)
    monkeypatch.setenv('SAFEZONE_CORS_ORIGINS', 'https://safezone.example')
    app = FastAPI()
    register_companion(app, tmp_path / 'v.db')
    client = TestClient(app)
    base = '/patients/p/companion'
    sid = client.post(base + '/sessions', json={'name': 'Sai', 'language': 'th', 'client_id': 'v',
                                                'online_consent': True, 'realtime': True}).json()['id']

    def connect(origin):
        return client.post(f'{base}/sessions/{sid}/realtime/connect', headers={'origin': origin},
                           json={'offer': SDP, 'language': 'th', 'consent': True}).status_code

    assert connect('http://localhost:3000') == 403  # not in the configured list any more
    assert connect('https://safezone.example') == 200
