import pytest
from backend import line_notify
from backend.outings import status, due_prompts
from backend.tests.test_api import client, configure  # noqa: F401  (fixture and helper)

DEST = 0.01  # about 1.1 km north of home at (0, 0)
DAY = '2026-11-22'  # a past Sunday: the B1 guard rejects readings >5 min in the future


def reading(client, hhmm, lat, accuracy=8):
    response = client.post('/locations', json=dict(patient_id='p', latitude=lat, longitude=0,
        timestamp=f'{DAY}T{hhmm}:00Z', accuracy_m=accuracy, scenario='normal'))
    assert response.status_code == 201
    return client.get('/patients/p/risk').json()


def alerts(client):
    return client.get('/patients/p/alerts').json()


def outing_body(**changes):
    body = dict(title="Lunch at Tom's house", place_name="Tom's house", latitude=DEST, longitude=0, radius_m=150,
                start=f'{DAY}T12:00:00Z', end=f'{DAY}T15:00:00Z', companion_name='Priya', checkin_interval_min=30, travel_min=30)
    body.update(changes)
    return body


def make(client, **changes):
    response = client.post('/patients/p/outings', json=outing_body(**changes))
    assert response.status_code == 201, response.text
    return response.json()


def listing(client, hhmm, day=DAY):
    return client.get('/patients/p/outings', params={'at': f'{day}T{hhmm}:00Z'}).json()['outings'][0]


def tap(client, outing, action, hhmm):
    response = client.post(f"/checkin/{outing['companion_token']}", json={'action': action, 'at': f'{DAY}T{hhmm}:00Z'})
    assert response.status_code == 200, response.text


def test_destination_is_unsafe_without_an_outing(client):
    configure(client)
    reading(client, '10:00', 0)
    assert reading(client, '10:05', DEST)['crossing'] == 'exit'
    assert len(alerts(client)) == 1


def test_outing_opens_a_zone_for_its_window(client):
    configure(client)
    make(client)
    reading(client, '11:30', 0)
    assert reading(client, '11:50', DEST)['geofence_state'] == 'inside'
    assert reading(client, '15:00', DEST)['geofence_state'] == 'inside'
    assert alerts(client) == []
    # The zone closes 30 minutes after the end; staying on raises the normal exit alert.
    assert reading(client, '15:45', DEST)['crossing'] == 'exit'
    assert len(alerts(client)) == 1


def test_zone_stays_shut_before_it_opens(client):
    configure(client)
    make(client)
    reading(client, '11:00', 0)
    assert reading(client, '11:10', DEST)['crossing'] == 'exit'


def test_cancelled_and_ended_outings_close_the_zone(client):
    configure(client)
    outing = make(client)
    assert client.post(f"/patients/p/outings/{outing['id']}/events", json={'kind': 'ended', 'at': f'{DAY}T11:55:00Z'}).json()['zone_open'] is False
    reading(client, '11:50', 0)
    assert reading(client, '12:10', DEST)['crossing'] == 'exit'


def test_extend_keeps_the_zone_open(client):
    configure(client)
    outing = make(client)
    extended = client.post(f"/patients/p/outings/{outing['id']}/events", json={'kind': 'extended', 'minutes': 60, 'at': f'{DAY}T14:50:00Z'}).json()
    assert extended['end'] == f'{DAY}T16:00:00+00:00'
    reading(client, '14:00', 0)
    assert reading(client, '16:20', DEST)['geofence_state'] == 'inside'


def test_travel_pause_then_arrival(client):
    configure(client)
    outing = make(client)
    reading(client, '11:35', 0)
    tap(client, outing, 'depart', '11:40')
    mid = reading(client, '11:50', DEST / 2)
    assert mid['paused'] is True and mid['crossing'] is None
    assert alerts(client) == []
    assert listing(client, '11:51')['phase'] == 'travelling'
    assert reading(client, '11:58', DEST)['geofence_state'] == 'inside'
    assert listing(client, '11:59')['phase'] == 'starting'  # arrived a minute before the planned start
    assert listing(client, '11:59')['travel_active'] is False
    assert listing(client, '12:05')['phase'] == 'at_destination'


def test_pause_expires_and_alerts(client):
    configure(client)
    outing = make(client)
    reading(client, '11:35', 0)
    tap(client, outing, 'depart', '11:40')
    assert reading(client, '11:50', DEST / 2)['paused'] is True
    assert reading(client, '12:05', DEST / 2)['paused'] is True
    late = reading(client, '12:15', DEST / 2)  # travel time of 30 min ended at 12:10
    assert late['paused'] is False and late['crossing'] == 'exit'
    assert len(alerts(client)) == 1
    assert listing(client, '12:15')['phase'] == 'not_arrived'


def test_without_the_tap_the_exit_alert_still_fires(client):
    configure(client)
    make(client)
    reading(client, '11:35', 0)
    assert reading(client, '11:50', DEST / 2)['crossing'] == 'exit'


def test_checkin_states_and_help(client):
    configure(client)
    outing = make(client)
    assert listing(client, '12:20')['checkin']['status'] == 'waiting'
    assert listing(client, '12:32')['checkin']['status'] == 'due'
    assert listing(client, '12:45')['checkin']['status'] == 'missed'
    tap(client, outing, 'ok', '12:35')
    assert listing(client, '12:45')['checkin'] == {'due_at': f'{DAY}T13:05:00+00:00', 'status': 'waiting'}
    tap(client, outing, 'need_help', '12:50')
    assert listing(client, '12:51')['help'] == 'need_help'
    assert listing(client, '15:10')['phase'] == 'overdue'


def test_checkins_can_be_off(client):
    make(client, checkin_interval_min=0)
    assert listing(client, '13:00')['checkin'] is None


def test_weekly_outing_repeats_at_the_same_local_time(client):
    make(client, repeat='weekly')
    nxt = listing(client, '12:30', '2026-12-06')
    assert nxt['phase'] == 'at_destination' and nxt['start'] == '2026-12-06T12:00:00+00:00'
    assert listing(client, '12:30', '2026-12-04')['phase'] == 'upcoming'


@pytest.mark.parametrize('changes', [
    dict(end=f'{DAY}T11:00:00Z'), dict(start='2026-11-29T12:00:00'), dict(tz='Mars/Base'),
    dict(checkin_interval_min=20), dict(radius_m=5), dict(end='2026-11-30T13:00:00Z'), dict(title=''),
])
def test_invalid_outings_are_rejected(client, changes):
    assert client.post('/patients/p/outings', json=outing_body(**changes)).status_code == 422


def test_update_keeps_the_companion_link(client):
    outing = make(client)
    updated = client.put(f"/patients/p/outings/{outing['id']}", json=outing_body(title='Dinner', travel_min=45)).json()
    assert updated['title'] == 'Dinner' and updated['travel_min'] == 45
    assert updated['companion_token'] == outing['companion_token']
    assert client.put('/patients/p/outings/missing', json=outing_body()).status_code == 404


def test_companion_page(client):
    outing = make(client)
    token = outing['companion_token']
    page = client.get(f'/checkin/{token}', params={'at': f'{DAY}T11:40:00Z'}).json()
    assert page['prompt'] == 'depart' and page['title'] == "Lunch at Tom's house"
    assert client.get(f'/checkin/{token}', params={'at': f'{DAY}T12:30:00Z'}).json()['prompt'] == 'checkin'
    assert client.get('/checkin/nope').status_code == 404
    tap(client, outing, 'home', '13:00')
    closed = client.post(f'/checkin/{token}', json={'action': 'ok', 'at': f'{DAY}T13:05:00Z'})
    assert closed.status_code == 409
    assert client.post(f'/checkin/{token}', json={'action': 'bogus'}).status_code == 422


def test_outings_are_private_to_the_patient(client):
    make(client)
    assert client.get('/patients/other/outings').json()['outings'] == []


def test_dispatch_sends_each_prompt_once(client, monkeypatch):
    sent = []
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: sent.append((user, messages)) or True)
    outing = make(client, companion_line_user_id='Uabc')
    first = client.post('/patients/p/outings/dispatch', params={'at': f'{DAY}T11:35:00Z'}).json()['sent']
    assert [s['kind'] for s in first] == ['depart'] and first[0]['delivered'] is True
    assert client.post('/patients/p/outings/dispatch', params={'at': f'{DAY}T11:36:00Z'}).json()['sent'] == []
    assert sent[0][0] == 'Uabc'
    uris = [a['uri'] for a in sent[0][1][0]['template']['actions']]
    assert uris[0].endswith(f"/checkin/{outing['companion_token']}?action=depart")
    due = client.post('/patients/p/outings/dispatch', params={'at': f'{DAY}T12:45:00Z'}).json()['sent']
    assert [s['kind'] for s in due] == ['checkin', 'reminder']


def test_ask_now_and_disconnected_companion(client, monkeypatch):
    monkeypatch.setattr(line_notify, 'push', lambda user, messages: True)
    linked, bare = make(client, companion_line_user_id='Uabc'), make(client, title='Other')
    ok = client.post(f"/patients/p/outings/{linked['id']}/ask", params={'at': f'{DAY}T12:30:00Z'}).json()
    assert ok == {'kind': 'checkin', 'delivered': True, 'companion_connected': True}
    nope = client.post(f"/patients/p/outings/{bare['id']}/ask", params={'at': f'{DAY}T12:30:00Z'}).json()
    assert nope['delivered'] is False and nope['companion_connected'] is False


def test_line_push_needs_a_token(monkeypatch):
    monkeypatch.delenv('LINE_CHANNEL_ACCESS_TOKEN', raising=False)
    assert line_notify.push('Uabc', []) is False
    message = line_notify.build_message(dict(title='T', companion_token='tok'), 'arrive')
    assert len(message['template']['actions']) == 3
    assert all(len(a['label']) <= 20 for a in message['template']['actions'])


def test_pure_status_has_no_prompts_when_closed():
    row = dict(id='o', title='T', place_name='P', latitude=0, longitude=0, radius_m=100, start_utc='2026-11-29T12:00:00+00:00',
               end_utc='2026-11-29T13:00:00+00:00', repeat='once', tz='Asia/Bangkok', companion_name='', companion_line_user_id=None,
               companion_token='t', checkin_interval_min=30, travel_min=30, cancelled_at=None)
    from backend.outings import parse
    assert status(row, [], parse('2026-11-30T00:00:00Z'))['phase'] == 'closed'
    assert due_prompts(row, [], parse('2026-11-30T00:00:00Z')) == []


def test_caregiver_can_mark_departure_from_the_app(client):  # noqa: F811
    configure(client)
    made = make(client)
    assert listing(client, '11:50')['travel_active'] is False
    response = client.post(f"/patients/p/outings/{made['id']}/events", json={'kind': 'departed', 'at': f'{DAY}T11:50:00Z'})
    assert response.status_code == 200 and response.json()['travel_active'] is True
    assert reading(client, '12:00', DEST * 0.3)['paused'] is True     # the exit alert is paused, same as a companion tap
    assert listing(client, '12:15')['phase'] == 'travelling' and listing(client, '12:25')['phase'] == 'not_arrived'
