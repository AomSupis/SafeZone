import base64
import hashlib
import hmac
import json

from datetime import datetime, timezone

import pytest
from backend import line_notify, main
from backend.tests.test_api import client  # noqa: F401  (fixture)
from backend.tests.test_outings import DAY, make

SECRET = 'test-secret'


@pytest.fixture
def line(client, monkeypatch):  # noqa: F811
    monkeypatch.setenv('LINE_CHANNEL_SECRET', SECRET)
    monkeypatch.setattr(main.clock, 'now', lambda: datetime(2026, 11, 22, 12, 30, tzinfo=timezone.utc))
    replies = []
    monkeypatch.setattr(line_notify, 'reply', lambda token, messages: replies.append((token, messages[0]['text'])) or True)

    def send(events, secret=SECRET, signed=True):
        body = json.dumps({'destination': 'Ubot', 'events': events}).encode()
        headers = {'Content-Type': 'application/json'}
        if signed:
            headers['X-Line-Signature'] = base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
        return client.post('/line/webhook', content=body, headers=headers)

    send.replies = replies
    send.client = client
    return send


def message(text, user='Ufriend', event_id='e1'):
    return {'type': 'message', 'webhookEventId': event_id, 'replyToken': 'r-' + event_id, 'source': {'userId': user},
            'message': {'type': 'text', 'text': text}}


def postback(data, user='Ufriend', event_id='e2'):
    return {'type': 'postback', 'webhookEventId': event_id, 'replyToken': 'r-' + event_id, 'source': {'userId': user},
            'postback': {'data': data}}


def test_signature_is_required(line):
    assert line([], signed=False).status_code == 401
    assert line([], secret='wrong').status_code == 401
    assert line([]).status_code == 200


def test_webhook_needs_a_configured_secret(client, monkeypatch):  # noqa: F811
    monkeypatch.delenv('LINE_CHANNEL_SECRET', raising=False)
    assert client.post('/line/webhook', content=b'{}').status_code == 503


def test_follow_gets_instructions(line):
    line([{'type': 'follow', 'webhookEventId': 'f1', 'replyToken': 'r-f1', 'source': {'userId': 'Ufriend'}}])
    assert 'join CODE' in line.replies[0][1]


def test_join_links_the_outing_and_same_named_companion(line):
    first = make(line.client, companion_name='Priya')
    second = make(line.client, title='Other', companion_name='Priya')
    line([message(f"join {first['companion_token']}")])
    assert 'connected' in line.replies[-1][1]
    for outing in (first, second):
        listed = [o for o in line.client.get('/patients/p/outings').json()['outings'] if o['id'] == outing['id']][0]
        assert listed['companion_connected'] is True


def test_join_rejects_unknown_code(line):
    line([message('join not-a-real-code')])
    assert "isn't valid" in line.replies[-1][1]


def test_postback_records_the_tap_and_ignores_other_users(line):
    outing = make(line.client, companion_name='Priya')
    line([message(f"join {outing['companion_token']}", event_id='j')])
    data = f"a=need_help&t={outing['companion_token']}"
    line([postback(data, user='Ustranger', event_id='p1')])
    assert "isn't valid" in line.replies[-1][1]
    line([postback(data, event_id='p2')])
    assert 'family has been told' in line.replies[-1][1]
    listed = line.client.get('/patients/p/outings', params={'at': f'{DAY}T12:30:00Z'}).json()['outings'][0]
    assert listed['help'] == 'need_help'


def test_duplicate_events_are_handled_once(line):
    line([message('hello', event_id='same')])
    line([message('hello', event_id='same')])
    assert len(line.replies) == 1


def test_button_messages_use_postbacks():
    msg = line_notify.build_message(dict(title='T', companion_token='tok'), 'arrive')
    assert msg['template']['actions'][0] == {'type': 'postback', 'label': "We've arrived", 'displayText': "We've arrived", 'data': 'a=arrived&t=tok'}


def test_button_card_text_fits_lines_limit():
    long = dict(title='A very long outing title that goes on and on ' * 5, companion_token='tok')
    for kind in ('depart', 'arrive', 'checkin', 'reminder'):
        template = line_notify.build_message(long, kind)['template']
        assert 'title' not in template and len(template['text']) <= 160
