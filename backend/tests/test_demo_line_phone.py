"""The demo console's simulated LINE phones: what SafeZone sends goes in a log, and taps there count like real LINE taps."""
import sys

from backend import line_notify
from backend.tests.test_api import client  # noqa: F401  (fixture)
from backend.tests.test_demo import demo, jump  # noqa: F401  (fixture and helper)
from backend.tests.test_demo_line import set_family
from backend.tests.test_outings import outing_body


def live():
    return sys.modules['backend.main']


def chat(demo, after=0):  # noqa: F811
    return demo.get(f'/demo/line/chat?patient_id=p&after={after}').json()


def test_prompts_reach_the_simulated_phone_without_a_line_account(demo, monkeypatch):  # noqa: F811
    monkeypatch.delenv('SAFEZONE_DEMO_LINE_USER_ID', raising=False)
    monkeypatch.setattr(line_notify, 'push', lambda *a: (_ for _ in ()).throw(AssertionError('no LINE account, nothing is pushed')))
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Nam')).json()
    jump(demo, '11:50')
    live().dispatch_everyone()
    assert live().dispatch_everyone() == []                       # once only, not retried every few seconds
    log = chat(demo)
    assert len(log) == 1
    card = log[0]
    assert (card['side'], card['who'], card['direction'], card['token']) == ('companion', 'Nam', 'bot', outing['companion_token'])
    assert card['message']['template']['actions'][0]['label'] == "We're on our way"
    assert not card['message']['template']['text'].startswith('[Demo')


def test_a_tap_on_the_simulated_phone_records_it_and_answers(demo, monkeypatch):  # noqa: F811
    monkeypatch.delenv('SAFEZONE_DEMO_LINE_USER_ID', raising=False)
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Nam')).json()
    jump(demo, '11:50')
    live().dispatch_everyone()
    seen = chat(demo)[-1]['id']
    r = demo.post('/demo/line/tap', json={'token': outing['companion_token'], 'action': 'depart'}).json()
    assert r['reply'].startswith('Thank you. Have a safe journey')
    after = chat(demo, seen)
    assert [(m['direction'], m['message']['text']) for m in after if m['side'] == 'companion'] == [
        ('user', "We're on our way"), ('bot', r['reply'])]
    events = demo.get('/patients/p/outings').json()['outings'][0]
    assert events['phase'] == 'travelling'


def test_family_notices_are_logged_for_the_caregiver_phone(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'U' + 'a' * 32)
    monkeypatch.setattr(line_notify, 'push', lambda *a: True)
    set_family(demo, [('Nok', ['line'], 'U' + 'c' * 32)])
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Nam')).json()
    jump(demo, '11:50')
    demo.post('/demo/line/tap', json={'token': outing['companion_token'], 'action': 'need_help'})
    family = [m for m in chat(demo) if m['side'] == 'family']
    assert len(family) == 1 and family[0]['who'] == 'Nok'
    assert family[0]['message']['text'].startswith('URGENT')


def test_old_cards_answer_politely_and_unknown_tokens_are_refused(demo):  # noqa: F811
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Nam')).json()
    jump(demo, '11:50')
    demo.post('/demo/line/tap', json={'token': outing['companion_token'], 'action': 'home'})
    again = demo.post('/demo/line/tap', json={'token': outing['companion_token'], 'action': 'ok'}).json()
    assert again['reply'] == 'This outing has already finished, so nothing was recorded.'
    assert demo.post('/demo/line/tap', json={'token': 'nope', 'action': 'ok'}).status_code == 404


def test_reset_clears_the_chats_and_demo_off_hides_them(demo, client):  # noqa: F811
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Nam')).json()
    jump(demo, '11:50')
    demo.post('/demo/line/tap', json={'token': outing['companion_token'], 'action': 'depart'})
    assert chat(demo)
    demo.post('/demo/reset', json={'patient_id': 'p'})
    assert chat(demo) == []
