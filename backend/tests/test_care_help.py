"""Care-companion help phrases raise an alert on the EXISTING ladder, and nowhere else."""
from datetime import datetime, timedelta, timezone

import pytest

from backend.companion_help import needs_help
from backend.ladder.store import DEFAULT_RECIPIENTS
from backend.tests.test_api import client  # noqa: F401

P = 'p'
BASE = f'/patients/{P}/companion'
SDP = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'
ORIGIN = {'origin': 'http://localhost:3000'}


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    monkeypatch.setenv('SAFEZONE_HELP_COOLDOWN_S', '600')
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '30')
    monkeypatch.setenv('OPENAI_API_KEY', 'fake-test-key')  # never used: model_reply and create_call are stubbed
    monkeypatch.setattr('backend.companion.model_reply', lambda turn, lang: 'I am here with you.')
    monkeypatch.setattr('backend.companion.create_call', lambda *args: (SDP, 'rtc_test'))
    monkeypatch.setattr('backend.companion.hang_up', lambda *args: None)


def session(client, mode='scripted', key='s1'):
    body = {'name': 'Sai', 'language': 'en', 'client_id': key}
    if mode == 'openai':
        body['online_consent'] = True
    if mode == 'realtime':
        body.update(online_consent=True, realtime=True)
    return client.post(BASE + '/sessions', json=body).json()['id']


def say(client, sid, text, key):
    return client.post(f'{BASE}/sessions/{sid}/messages', json={'text': text, 'client_id': key, 'language': 'en'})


def reading(client, lat=0.0, at=None, scenario='normal'):
    at = at or datetime.now(timezone.utc)
    assert client.post('/locations', json=dict(patient_id=P, latitude=lat, longitude=0, timestamp=at.isoformat(),
                                               accuracy_m=5, scenario=scenario)).status_code == 201


def incidents(client):
    return client.get(f'/patients/{P}/incidents').json()


def line_waves(incident):
    waves = [s for s in incident['steps'] if any(d['channel'] == 'line' for d in s['deliveries'])]
    return [w['kind'] for w in waves], sum(1 for w in waves for d in w['deliveries'] if d['channel'] == 'line')


def recipients(client):
    return len([r for r in DEFAULT_RECIPIENTS if 'line' in r.channels])  # no recipients configured: the defaults


def test_phrases():
    for text in ['I need help', 'Help me please', "I'm lost", 'I have fallen', 'I fell in the garden', 'help, I fell',
                 'chest pain', "I can't breathe", 'it hurts', 'call an ambulance', 'this is an emergency',
                 'help me get up', 'help me up', 'help me find my way home', 'please help me get home',
                 "can't get up", "don't know where I am", 'my chest hurts',
                 'ช่วยด้วย', 'ฉันหลงทาง', 'เจ็บหน้าอก', 'ปวดมาก', 'ปวดท้อง', 'ปวดท้องมาก', 'ปวดหลังมาก',
                 'หายใจไม่ออก', 'ล้ม', 'ฉันล้ม', 'ลุกไม่ขึ้น', 'ไม่รู้ว่าอยู่ที่ไหน']:
        assert needs_help(text), text
    for text in ['I slept well', 'I would like Nam to call me.', 'I am lonely today', 'No pain today', "I'm not in pain",
                 "I don't need help, thanks", 'สบายดี ไม่เจ็บ', 'Tell me about the temple', 'the helpful nurse',
                 # Everyday phrases that used to fire (B1): must stay false.
                 'I fell asleep early', 'I fell asleep early last night', 'I fell in love with the garden',
                 "Can you help me remember my daughter's name?", 'Please help me find the TV remote',
                 'What is the emergency number?', 'I watched a film about an ambulance driver',
                 'It hurts when I laugh', 'ปวดหัวนิดหน่อย', 'ปวดเมื่อยนิดหน่อย', 'เพลงนี้เศร้าจนเจ็บใจ',
                 "I don't have chest pain", 'No chest pain today', 'ไม่ได้เจ็บหน้าอก',
                 # ล้ม compounds that are not a fall.
                 'ล้มเหลว', 'ล้มเลิก', 'โครงการนี้ล้มเหลว', 'เขาล้มเลิกแผนนั้น']:
        assert not needs_help(text), text




def test_falling_asleep_opens_no_incident_and_sends_no_line(client):
    reading(client)
    sid = session(client)
    assert say(client, sid, 'I fell asleep early last night', 'm1').status_code == 200
    assert incidents(client) == []
    assert client.get(f'/patients/{P}/alerts').json() == []
    assert client.get(f'/patients/{P}/incidents?status=all').json() == []


def test_a_help_phrase_opens_one_labelled_incident_and_a_repeat_does_not_duplicate(client):
    reading(client)
    sid = session(client)
    assert incidents(client) == []
    assert say(client, sid, 'I need help', 'm1').status_code == 200
    found = incidents(client)
    assert len(found) == 1 and found[0]['status'] == 'open'
    assert 'care companion' in found[0]['steps'][0]['note'] and 'I need help' not in found[0]['steps'][0]['note']
    alerts = client.get(f'/patients/{P}/alerts').json()
    assert [a['kind'] for a in alerts] == ['care_help'] and 'I need help' not in alerts[0]['message']
    assert line_waves(found[0]) == (['line'], recipients(client))
    for i in range(3):  # repeats inside the cooldown, in several forms
        say(client, sid, 'please help me!', f'r{i}')
        reading(client)
    again = incidents(client)
    assert [i['id'] for i in again] == [found[0]['id']]
    assert line_waves(again[0]) == (['line'], recipients(client))
    assert len(client.get(f'/patients/{P}/alerts').json()) == 1


def test_a_repeat_after_the_cooldown_still_does_not_add_a_second_wave_to_the_same_incident(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HELP_COOLDOWN_S', '0')
    reading(client)
    sid = session(client)
    say(client, sid, 'I need help', 'm1')
    say(client, sid, 'I need help again', 'm2')
    only = incidents(client)
    assert len(only) == 1 and line_waves(only[0]) == (['line'], recipients(client))


def test_a_non_help_phrase_does_nothing(client):
    reading(client)
    sid = session(client)
    for i, text in enumerate(['I slept well', 'I am a little lonely', 'I would like Nam to call me.', "I don't need help"]):
        assert say(client, sid, text, f'n{i}').status_code == 200
    assert incidents(client) == [] and client.get(f'/patients/{P}/alerts').json() == []


def test_help_attaches_to_an_open_zone_exit_incident_without_a_second_incident(client):
    client.put(f'/patients/{P}/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
    now = datetime.now(timezone.utc)
    reading(client, 0, now - timedelta(seconds=20))
    reading(client, 0.004, now - timedelta(seconds=10))
    zone = incidents(client)
    assert len(zone) == 1 and line_waves(zone[0]) == (['line'], recipients(client))
    sid = session(client)
    say(client, sid, "I'm lost", 'm1')
    after = incidents(client)
    assert [i['id'] for i in after] == [zone[0]['id']]
    kinds, deliveries = line_waves(after[0])
    assert kinds == ['line', 'care_help'] and deliveries == 2 * recipients(client)
    assert [a['kind'] for a in client.get(f'/patients/{P}/alerts').json()] == ['zone']  # no second alert
    say(client, sid, 'help me', 'm2')
    assert line_waves(incidents(client)[0]) == (kinds, deliveries)


def test_help_attaches_to_an_open_heart_rate_incident(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '0')
    now = datetime.now(timezone.utc)
    for i in range(3):
        reading(client, 0, now - timedelta(seconds=180 - i * 90), 'wandering')
    hr = incidents(client)
    assert len(hr) == 1 and [a['kind'] for a in client.get(f'/patients/{P}/alerts').json()] == ['heart_rate']
    sid = session(client)
    say(client, sid, 'chest pain', 'm1')
    after = incidents(client)
    assert [i['id'] for i in after] == [hr[0]['id']]
    assert line_waves(after[0]) == (['line', 'care_help'], 2 * recipients(client))


def test_a_heart_rate_spike_after_help_adds_its_own_single_wave(client):
    reading(client)
    sid = session(client)
    say(client, sid, 'I need help', 'm1')
    inc = incidents(client)[0]
    assert line_waves(inc)[0] == ['line']
    now = datetime.now(timezone.utc)
    for i in range(3):
        reading(client, 0, now + timedelta(seconds=i), 'wandering')
    assert len(incidents(client)) == 1


def test_openai_and_scripted_paths_raise_the_same_alert(client, monkeypatch):
    reading(client)
    scripted = session(client, 'scripted', 'a')
    say(client, scripted, 'I need help', 'm1')
    first = incidents(client)
    assert len(first) == 1
    client.post(f'/patients/{P}/incidents/{first[0]["id"]}/found', json={'by': 'Nok'})
    monkeypatch.setenv('SAFEZONE_HELP_COOLDOWN_S', '0')
    reading(client, 0)
    online = session(client, 'openai', 'b')
    assert say(client, online, 'I need help', 'm2').status_code == 200
    second = [i for i in incidents(client) if i['status'] == 'open']
    assert len(second) == 1
    assert [(s['kind'], s['note'].split(' (mock')[0]) for s in second[0]['steps'][:1]] == \
           [(s['kind'], s['note'].split(' (mock')[0]) for s in first[0]['steps'][:1]]
    assert line_waves(second[0]) == line_waves(first[0])


def test_a_failing_model_cannot_hide_a_help_request(client, monkeypatch):
    def boom(turn, lang):
        raise RuntimeError('model down')
    monkeypatch.setattr('backend.companion.model_reply', boom)
    reading(client)
    sid = session(client, 'openai')
    assert say(client, sid, 'I need help', 'm1').status_code == 502
    assert len(incidents(client)) == 1


def test_voice_transcripts_raise_the_same_alert(client):
    reading(client)
    sid = session(client, 'realtime')
    call = client.post(f'{BASE}/sessions/{sid}/realtime/connect', headers=ORIGIN,
                       json={'offer': SDP, 'language': 'en', 'consent': True}).json()
    def save(item, role, text, pos):
        return client.post(f'{BASE}/sessions/{sid}/realtime/transcript',
                           json={'connection_id': call['connection_id'], 'item_id': item, 'role': role, 'text': text, 'position': pos})
    save('a1', 'assistant', 'I need help', 0)  # her assistant saying it is not her
    assert incidents(client) == []
    save('u1', 'user', 'I need help', 1)
    assert len(incidents(client)) == 1
    save('u1', 'user', 'I need help', 1)
    assert len(incidents(client)) == 1


def test_help_with_nowhere_to_attach_waits_for_a_location_and_then_opens_once(client):
    sid = session(client)
    say(client, sid, 'I need help', 'm1')  # no location reading yet
    assert incidents(client) == []
    reading(client)
    found = incidents(client)
    assert len(found) == 1 and [a['kind'] for a in client.get(f'/patients/{P}/alerts').json()] == ['care_help']
    reading(client)
    assert [i['id'] for i in incidents(client)] == [found[0]['id']]


def test_after_found_a_repeat_inside_the_cooldown_stays_quiet(client):
    reading(client)
    sid = session(client)
    say(client, sid, 'I need help', 'm1')
    incident = incidents(client)[0]
    assert client.post(f'/patients/{P}/incidents/{incident["id"]}/found', json={'by': 'Nok'}).status_code == 200
    reading(client)
    say(client, sid, 'I need help', 'm2')
    assert [i['status'] for i in incidents(client)] == ['found']


def test_help_on_an_acknowledged_incident_attaches_and_does_not_rearm(client):
    """N2: a help phrase on an already-acknowledged zone incident still attaches a care_help LINE wave.

    Re-arming the call is skipped: the ladder has no replied→line_sent transition, and call_due_at is
    computed from the original LINE step, so flipping the state back would fire the call immediately.
    The bell row for this case is covered by the frontend attachedHelpAlert tests.
    """
    client.put(f'/patients/{P}/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
    now = datetime.now(timezone.utc)
    reading(client, 0.0, now - timedelta(seconds=20))
    reading(client, 0.01, now - timedelta(seconds=10))
    zone = incidents(client)
    assert len(zone) == 1 and zone[0]['state'] == 'line_sent'
    alert = client.get(f'/patients/{P}/alerts').json()[0]
    assert client.post(f"/patients/{P}/alerts/{alert['id']}/acknowledge").status_code == 200
    assert incidents(client)[0]['state'] == 'replied'
    sid = session(client)
    say(client, sid, 'I need help', 'm1')
    after = incidents(client)
    assert [i['id'] for i in after] == [zone[0]['id']]
    kinds, deliveries = line_waves(after[0])
    assert kinds == ['line', 'care_help'] and deliveries == 2 * recipients(client)
    assert after[0]['state'] == 'replied' and after[0]['call_due_at'] is None
    assert not any(s['kind'] == 'call' for s in after[0]['steps'])
    # A repeat is idempotent: no second care_help wave, still no call.
    say(client, sid, 'I need help', 'm2')
    again = incidents(client)[0]
    assert line_waves(again) == (kinds, deliveries) and again['state'] == 'replied'
    # There is still no unacked API alert (a location can only carry one); the bell uses the attached step.
    assert not [a for a in client.get(f'/patients/{P}/alerts').json() if not a['acknowledged_at']]


# B3: the reply only says the care circle was told when an alert was really opened or attached.
CLAIM = 'let your care circle know you asked for help'
NEUTRAL = 'If you need help, I can let your care circle know'


def last_reply(response):
    return response.json()['messages'][-1]['text']


def test_b3_no_chest_pain_today_gets_no_emergency_text_and_no_alert(client):
    reading(client)
    sid = session(client)
    reply = last_reply(say(client, sid, 'No chest pain today', 'm1'))
    assert 'emergency services' not in reply and CLAIM not in reply
    assert incidents(client) == []


def test_b3_cant_breathe_with_no_location_reading_does_not_claim_an_alert(client):
    sid = session(client)
    reply = last_reply(say(client, sid, "I can't breathe", 'm1'))  # no reading: the alert stays pending
    assert 'emergency services' in reply and NEUTRAL in reply and CLAIM not in reply
    assert incidents(client) == []


def test_b3_cant_breathe_with_a_reading_claims_the_alert_that_was_opened(client):
    reading(client)
    sid = session(client)
    reply = last_reply(say(client, sid, "I can't breathe", 'm1'))
    assert CLAIM in reply and len(incidents(client)) == 1


def test_b3_a_debounced_repeat_uses_neutral_copy(client):
    reading(client)
    sid = session(client)
    assert CLAIM in last_reply(say(client, sid, 'I need help, please call Nam', 'm1'))
    again = last_reply(say(client, sid, "I can't breathe", 'm2'))  # inside the cooldown: no new alert
    assert CLAIM not in again and NEUTRAL in again


def test_b3_thai_neutral_and_claim_copy():
    from backend.companion import local_reply
    said = [{'role': 'user', 'text': 'ช่วยด้วย อยากให้หนามโทรหา'}]
    assert 'ฉันได้แจ้งผู้ดูแลของคุณแล้ว' in local_reply(said, 'th', True)
    neutral = local_reply(said, 'th', False)
    assert 'ฉันได้แจ้งผู้ดูแลของคุณแล้ว' not in neutral and 'ฉันสามารถแจ้งผู้ดูแลของคุณได้' in neutral
    danger = [{'role': 'user', 'text': 'หายใจไม่ออก'}]
    assert 'ฉันได้แจ้งผู้ดูแลของคุณแล้ว' not in local_reply(danger, 'th', False)


def test_b3_the_listed_help_phrases_still_fire():
    assert needs_help('help me get up') and needs_help('ปวดท้อง')
