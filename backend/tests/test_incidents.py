import sys
from datetime import datetime, timedelta, timezone

from backend.tests.test_api import client, configure  # noqa: F401
from backend.tests.test_demo import demo  # noqa: F401


def jump(c, t):
    assert c.post('/demo/clock', json={'to': t.isoformat(), 'speed': 0}).status_code == 200


def walk(c, t):
    for sec, lat in ((0, 0), (1, .002)):
        assert c.post('/locations', json={'patient_id': 'p', 'latitude': lat, 'longitude': 0,
                      'timestamp': (t + timedelta(seconds=sec)).isoformat(), 'accuracy_m': 8}).status_code == 201


def test_ladder(demo, monkeypatch):
    from backend import line_notify
    def fail(*args, **kwargs):
        raise AssertionError('notification sent')
    monkeypatch.setattr(line_notify, 'push', fail)
    monkeypatch.setattr(line_notify, 'build_message', fail)
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=2))
    walk(demo, now - timedelta(minutes=1))
    sys.modules['backend.main'].dispatcher.drain()
    items = demo.get('/patients/p/incidents').json()
    assert len(items) == 1 and len(items[0]['steps']) == 1
    item = items[0]
    assert item['stage'] == 'line_sent' and item['steps'][0]['delivery'] == 'mock'
    assert len(item['steps'][0]['deliveries']) == 2
    assert all(d['status'] == 'mock_recorded' for d in item['steps'][0]['deliveries'])
    due = datetime.fromisoformat(item['call_due_at'])
    jump(demo, due - timedelta(seconds=1))
    assert demo.get(f"/patients/p/incidents/{item['id']}").json()['state'] == 'line_sent'
    jump(demo, due)
    path = f"/patients/p/incidents/{item['id']}"
    called = demo.get(path).json()
    assert called['stage'] == 'calling' and called['steps'][1]['at'] == due.isoformat()
    assert len(called['steps'][1]['deliveries']) == 1
    assert demo.post(path + '/reply', json={'by': 'Sam'}).json()['state'] == 'replied'
    assert demo.post('/patients/p/incidents/escalate').json() == {'escalated': []}
    found = demo.post(path + '/found', json={'by': 'Sam'}).json()
    assert found['stage'] == 'found' and all(a['acknowledged_at'] for a in demo.get('/patients/p/alerts').json())
    assert demo.post(path + '/found', json={'by': 'Other'}).json() == found
    assert demo.post(path + '/reply', json={'by': 'Sam'}).status_code == 409
    assert demo.get('/patients/other/incidents/1').status_code == 404
    walk(demo, due + timedelta(seconds=2))
    assert len(demo.get('/patients/p/incidents').json()) == 2
    demo.post('/demo/reset', json={'patient_id': 'p'})
    assert demo.get('/patients/p/incidents').json() == []


def test_reply_and_acknowledge(demo):
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=1))
    item = demo.get('/patients/p/incidents').json()[0]
    path = f"/patients/p/incidents/{item['id']}"
    reply = demo.post(path + '/reply', json={'by': 'Sam'}).json()
    assert demo.post(path + '/reply', json={'by': 'Sam'}).json() == reply
    assert len(demo.post(path + '/reply', json={'by': 'Other'}).json()['steps']) == 3
    jump(demo, now + timedelta(hours=1))
    assert demo.get(path).json()['stage'] == 'replied'
    demo.post('/demo/reset', json={'patient_id': 'p', 'reset_clock': False})
    walk(demo, now + timedelta(minutes=1))
    item = demo.get('/patients/p/incidents').json()[0]
    assert demo.post(f"/patients/p/alerts/{item['alert_id']}/acknowledge").status_code == 200
    assert demo.get(f"/patients/p/incidents/{item['id']}").json()['steps'][-1]['by'] == 'dashboard'


def test_recipients(demo):
    assert demo.get('/patients/p/recipients').json()['placeholder'] is True
    data = {'recipients': [{'id': 'a', 'name': 'A', 'relation': '', 'channels': ['line'], 'priority': 2},
                           {'id': 'b', 'name': 'B', 'relation': '', 'channels': ['line', 'call'], 'priority': 1}]}
    assert demo.put('/patients/p/recipients', json=data).json()['placeholder'] is False
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=1))
    item = demo.get('/patients/p/incidents').json()[0]
    assert [d['recipient_id'] for d in item['steps'][0]['deliveries']] == ['b', 'a']
    jump(demo, datetime.fromisoformat(item['call_due_at']))
    item = demo.get(f"/patients/p/incidents/{item['id']}").json()
    assert item['steps'][1]['deliveries'][0]['recipient_id'] == 'b'
    demo.post('/demo/reset', json={'patient_id': 'p'})
    assert demo.get('/patients/p/incidents').json() == []
    assert demo.get('/patients/p/recipients').json()['placeholder'] is False

def test_recipients_demo_only(client):
    assert client.get('/patients/p/recipients').status_code == 404
    assert client.put('/patients/p/recipients', json={'recipients': []}).status_code == 404


def test_found_straight_from_line_sent_is_idempotent(demo):
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=1))
    item = demo.get('/patients/p/incidents').json()[0]
    assert item['state'] == 'line_sent' and item['allowed_actions'] == ['reply', 'found']
    path = f"/patients/p/incidents/{item['id']}/found"
    first, second = demo.post(path, json={'by': 'Nok'}), demo.post(path, json={'by': 'Nok'})
    assert first.status_code == second.status_code == 200 and first.json() == second.json()
    body = first.json()
    assert body['state'] == 'found' and body['allowed_actions'] == [] and body['call_due_at'] is None
    assert [s['kind'] for s in body['steps']] == ['line', 'found']
    jump(demo, now + timedelta(hours=1))  # long past the call window: a found incident never escalates
    assert [s['kind'] for s in demo.get(f"/patients/p/incidents/{item['id']}").json()['steps']] == ['line', 'found']
    assert demo.get('/patients/p/incidents?status=open').json() == []


def test_acknowledging_a_joined_alert_stops_the_call(demo):
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=3))       # exit 1 opens the incident
    walk(demo, now - timedelta(minutes=2))       # back in, exit 2 joins it with a new alert
    alerts = demo.get('/patients/p/alerts').json()
    incidents = demo.get('/patients/p/incidents').json()
    assert len(alerts) == 2 and len(incidents) == 1
    newest = max(a['id'] for a in alerts)
    assert newest != incidents[0]['alert_id']
    assert demo.post(f'/patients/p/alerts/{newest}/acknowledge').status_code == 200
    jump(demo, now + timedelta(hours=1))
    item = demo.get(f"/patients/p/incidents/{incidents[0]['id']}").json()
    assert item['state'] == 'replied' and [s['kind'] for s in item['steps']] == ['line', 'reply']


def test_acknowledging_an_old_alert_is_not_a_reply_to_a_new_incident(demo):
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=3))
    first = demo.get('/patients/p/incidents').json()[0]
    demo.post(f"/patients/p/incidents/{first['id']}/found", json={'by': 'Nok'})
    walk(demo, now - timedelta(minutes=2))
    second = demo.get('/patients/p/incidents?status=open').json()[0]
    demo.post(f"/patients/p/alerts/{first['alert_id']}/acknowledge")
    assert demo.get(f"/patients/p/incidents/{second['id']}").json()['state'] == 'line_sent'


def test_queued_deliveries_are_skipped_after_found_or_reply(demo, monkeypatch):
    main = sys.modules['backend.main']
    monkeypatch.setattr(main.dispatcher, 'kick', lambda: None)   # hold every delivery in the queue
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    walk(demo, now - timedelta(minutes=3))
    item = demo.get('/patients/p/incidents').json()[0]
    assert {d['status'] for d in item['steps'][0]['deliveries']} == {'pending'}
    path = f"/patients/p/incidents/{item['id']}"
    demo.post(path + '/found', json={'by': 'Nok'})
    send = main.incidents.dispatch_pending
    assert send(main.database, main.LOCK, main.incidents.notifiers, main.clock.now) == 2
    line = demo.get(path).json()['steps'][0]['deliveries']
    assert [d['status'] for d in line] == ['skipped', 'skipped'] and 'Found' in line[0]['detail']

    walk(demo, now - timedelta(minutes=2))                     # new incident; let its LINE step go out
    second = demo.get('/patients/p/incidents?status=open').json()[0]
    send(main.database, main.LOCK, main.incidents.notifiers, main.clock.now)
    jump(demo, datetime.fromisoformat(second['call_due_at']))
    path = f"/patients/p/incidents/{second['id']}"
    assert demo.get(path).json()['state'] == 'calling'          # call delivery queued, not sent
    demo.post(path + '/reply', json={'by': 'Nam'})
    send(main.database, main.LOCK, main.incidents.notifiers, main.clock.now)
    call = next(s for s in demo.get(path).json()['steps'] if s['kind'] == 'call')
    assert [d['status'] for d in call['deliveries']] == ['skipped'] and 'replied' in call['deliveries'][0]['detail']


def test_a_slow_notifier_does_not_block_gps_readings(demo, monkeypatch):
    import threading
    import time

    from backend.ladder import service
    from backend.ladder.models import DeliveryResult
    from backend.ladder.notifier import MockCallNotifier, Notifiers

    release = threading.Event()

    class SlowLine:
        channel = 'line'
        calls = 0

        def send(self, recipient, message):
            SlowLine.calls += 1
            release.wait(10)                                        # a LINE API that hangs until we let it go
            return DeliveryResult('sent', 'slow fake', 'ref')

    monkeypatch.setattr(service, 'notifiers', Notifiers(SlowLine(), MockCallNotifier()))
    main = sys.modules['backend.main']
    now = datetime(2026, 11, 22, 12, tzinfo=timezone.utc)
    jump(demo, now)
    configure(demo)
    started = time.monotonic()
    walk(demo, now - timedelta(minutes=3))                      # the exit queues deliveries and kicks the sender
    for i in range(5):                                          # more readings while the sender is stuck
        r = demo.post('/locations', json={'patient_id': 'p', 'latitude': .002, 'longitude': 0, 'accuracy_m': 8,
                                          'timestamp': (now - timedelta(minutes=2, seconds=-i)).isoformat()})
        assert r.status_code == 201
    assert time.monotonic() - started < 2, 'GPS readings waited on the notifier'
    assert demo.get('/patients/p/incidents').status_code == 200  # reads don't wait either
    deadline = time.monotonic() + 5
    while SlowLine.calls == 0 and time.monotonic() < deadline:
        time.sleep(0.01)
    assert SlowLine.calls == 1                                  # the sender really was busy during the readings
    release.set()
    assert main.dispatcher.drain(5)
    deliveries = demo.get('/patients/p/incidents').json()[0]['steps'][0]['deliveries']
    assert [d['status'] for d in deliveries] == ['sent', 'sent']
