import sys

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
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'Upresenter')
    outing = demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon')).json()
    assert outing['companion_connected'] is True
    own = demo.post('/patients/p/outings', json=outing_body(companion_name='Nurse', companion_line_user_id='Unurse')).json()
    assert own['companion_connected'] is True


def test_no_demo_routing_outside_demo_mode(client, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'Upresenter')
    outing = client.post('/patients/p/outings', json=outing_body()).json()
    assert outing['companion_connected'] is False


def test_scheduler_sends_due_prompts_for_every_patient(demo, monkeypatch):  # noqa: F811
    monkeypatch.setenv('SAFEZONE_DEMO_LINE_USER_ID', 'Upresenter')
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append((user, messages)) or True)
    demo.post('/patients/p/outings', json=outing_body(companion_name='Yai Boon'))
    demo.post('/patients/q/outings', json=outing_body(companion_name='Nam'))
    jump(demo, '11:50')
    assert len(live().dispatch_everyone()) == 2
    assert live().dispatch_everyone() == []               # each prompt goes out once
    assert sent[0][0] == 'Upresenter'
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
