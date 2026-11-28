import json
import sys
from urllib.parse import quote

from backend import envfile, line_notify
from backend.clock import clock
from backend.tests.test_api import client  # noqa: F401  (fixture)
from backend.tests.test_demo import demo, jump  # noqa: F401  (fixture and helper)
from backend.tests.test_outings import DAY, outing_body


def live():
    """The backend.main the current test client runs. The fixture reloads it, so never import it at module level."""
    return sys.modules['backend.main']


def test_env_file_parsing(tmp_path, monkeypatch):
    path = tmp_path / '.env'
    path.write_text('# comment\nA=1\nexport B="two words"\nC=\'x\'  \nD=plain # trailing\nEMPTY=\n')
    assert envfile.parse(path.read_text()) == {'A': '1', 'B': 'two words', 'C': 'x', 'D': 'plain', 'EMPTY': ''}
    monkeypatch.setenv('A', 'already')
    monkeypatch.delenv('B', raising=False)
    envfile.load([path])
    import os
    assert os.environ['A'] == 'already' and os.environ['B'] == 'two words'


def test_demo_companions_are_played_by_one_line_account(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'U'+'a'*32)
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon')).json()
    assert outing['companion_connected'] is True
    own = demo.post('/patients/p/outings', json=outing_body(companion_name='Nurse', companion_line_user_id='Unurse')).json()
    assert own['companion_connected'] is True


def test_no_demo_routing_outside_demo_mode(client, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'U'+'a'*32)
    outing = client.post('/patients/p/outings', json=outing_body()).json()
    assert outing['companion_connected'] is False


def test_scheduler_sends_due_prompts_for_every_patient(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'U'+'a'*32)
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append((user, messages)) or True)
    demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon'))
    demo.post('/patients/q/outings', json=outing_body(companion_name='Nam'))
    jump(demo, '11:50')
    assert len(live().dispatch_everyone()) == 2
    assert live().dispatch_everyone() == []               # each prompt goes out once
    assert sent[0][0] == 'U'+'a'*32
    assert sent[0][1][0]['template']['text'].startswith("[Demo: Yai Boon's LINE]")
    assert len(sent[0][1][0]['template']['text']) <= 160


def test_scheduler_thread_only_starts_when_asked(client, monkeypatch):  # noqa: F811
    monkeypatch.delenv('SAFEZONE_AUTO_DISPATCH', raising=False)
    started = []
    monkeypatch.setattr(live(), 'Thread', lambda **kw: type('T', (), {'start': lambda self: started.append(kw)})())
    live().start_dispatcher()
    assert started == []
    monkeypatch.setenv('SAFEZONE_AUTO_DISPATCH', '1')
    live().start_dispatcher()
    assert len(started) == 1
    live().stop_dispatcher()


JOINED = 'U' + 'b' * 32


def test_demo_outing_planned_before_the_account_was_known_still_sends(demo, monkeypatch):  # noqa: F811
    """The ID is resolved when sending: an outing saved with no LINE user uses the account that joined by code."""
    monkeypatch.delenv('SAFEZONE_DEMO_LINE_USER_ID', raising=False)
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append(user) or True)
    early = demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon')).json()
    assert early['companion_connected'] is False
    assert demo.post(f"/patients/p/outings/{early['id']}/ask").json()['delivered'] is False
    other = demo.post('/patients/p/outings', json=outing_body(companion_name='Sara')).json()
    with live().database() as db:
        live().line_join(db, JOINED, other['companion_token'])
        db.commit()
    result = demo.post(f"/patients/p/outings/{early['id']}/ask").json()
    assert result['delivered'] is True and sent == [JOINED]
    assert demo.get('/demo/line').json()['demo_user'] is True


def test_line_app_id_is_not_taken_for_a_user_id(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', '@my-line-id')
    status = demo.get('/demo/line').json()
    assert status['demo_user'] is False and status['demo_user_invalid'] is True
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon')).json()
    reason = demo.post(f"/patients/p/outings/{outing['id']}/ask").json()['reason']
    assert 'SAFEZONE_DEMO_LINE_USER_ID' in reason


FAMILY = 'U' + 'c' * 32


def set_family(app, recipients):
    with live().database() as db:
        db.execute("DELETE FROM recipients WHERE patient_id='p'")
        for i, (name, channels, user) in enumerate(recipients):
            db.execute('INSERT INTO recipients VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                       ('p', name.lower(), name, 'family', json.dumps(channels), user, None, i + 1))
        db.commit()


def test_companion_taps_notify_the_caregivers(client, monkeypatch):  # noqa: F811
    set_family(client, [('Nok', ['line', 'call'], FAMILY), ('Pim', ['call'], 'U' + 'd' * 32), ('Nam', ['line'], 'bad-id')])
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append((user, messages[0]['text'])) or True)
    outing = client.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon')).json()
    token = outing['companion_token']
    for action in ('depart', 'not_yet', 'arrived', 'cannot_see'):
        assert client.post(f'/checkin/{token}', json={'action': action, 'at': outing['start']}).status_code == 200
    # Only Nok: Pim has no LINE channel, Nam's ID is not a LINE user ID (and outside demo mode nobody stands in), "Not yet" tells nobody.
    assert [user for user, _ in sent] == [FAMILY] * 3
    assert 'Yai Boon: on the way to' in sent[0][1]
    assert 'Yai Boon: arrived at' in sent[1][1]
    assert sent[2][1].startswith('URGENT') and "can't see Mum" in sent[2][1]
    # The link opens that exact alert: the app's key is help-<outing id>-<last_response.at>.
    after = client.get('/patients/p/outings', params={'at': outing['start']}).json()['outings'][0]
    key = f"help-{outing['id']}-{after['last_response']['at']}"
    assert sent[2][1].endswith(f"/alerts/{quote(key, safe='')}")
    assert '/alerts' not in sent[1][1]                        # only urgent notices carry a link


def test_the_companion_is_not_told_about_their_own_tap(client, monkeypatch):  # noqa: F811
    set_family(client, [('Nok', ['line'], FAMILY), ('Nam', ['line'], 'U' + 'e' * 32)])
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append(user) or True)
    outing = client.post('/patients/p/outings', json=outing_body(companion_name='Nam')).json()
    client.post(f"/checkin/{outing['companion_token']}", json={'action': 'ok', 'at': outing['start']})
    assert sent == [FAMILY]


def test_failed_family_notice_still_records_the_tap(client, monkeypatch):  # noqa: F811
    set_family(client, [('Nok', ['line'], FAMILY)])
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: False)
    outing = client.post('/patients/p/outings', json=outing_body()).json()
    assert client.post(f"/checkin/{outing['companion_token']}", json={'action': 'arrived', 'at': outing['start']}).status_code == 200
    after = client.get('/patients/p/outings', params={'at': outing['start']}).json()['outings'][0]
    assert after['last_response']['kind'] == 'arrived'


def test_demo_caregivers_are_played_by_the_presenter_once(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', JOINED)
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append((user, messages[0]['text'])) or True)
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon')).json()
    demo.post(f"/checkin/{outing['companion_token']}", json={'action': 'arrived', 'at': outing['start']})
    # The default recipients, Nok and Nam, have no LINE account: one notice to the presenter, naming both.
    assert len(sent) == 1 and sent[0][0] == JOINED
    assert sent[0][1].startswith("[Demo: Nok's and Nam's LINE]")
    assert demo.get('/demo/line', params={'patient_id': 'p'}).json()['family'] is True


def test_demo_reset_keeps_the_presenters_line_account(demo, monkeypatch):  # noqa: F811
    monkeypatch.delenv('SAFEZONE_DEMO_LINE_USER_ID', raising=False)
    monkeypatch.setattr(line_notify, 'reply', lambda token, messages: True)
    live().process_line_events({'events': [{'type': 'message', 'replyToken': 'r', 'source': {'userId': JOINED},
                                            'message': {'type': 'text', 'text': 'hello'}}]})
    assert demo.get('/demo/line', params={'patient_id': 'p'}).json()['demo_user'] is True
    demo.post('/demo/reset', json={'patient_id': 'p'})
    assert demo.get('/demo/line', params={'patient_id': 'p'}).json()['demo_user'] is True
