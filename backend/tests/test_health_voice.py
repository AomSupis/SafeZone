from datetime import datetime, timedelta, timezone

from backend.clock import clock
from backend.tests.test_api import client  # noqa: F401


def test_health_sample(client):
    data = client.get('/patients/p/health/sample').json()
    assert data == client.get('/patients/p/health/sample').json()
    assert data['sample'] is True and len(data['days']) == 7
    assert all(s['status'] == 'roadmap' for s in data['sources'])
    assert [m['key'] for m in data['metrics']] == ['steps', 'resting_hr', 'sleep_h', 'hrv_ms']
    for d in data['days']:
        assert 1500 <= d['steps'] <= 7000 and 58 <= d['resting_hr'] <= 78
        assert 5 <= d['sleep_h'] <= 8.5 and 20 <= d['hrv_ms'] <= 55
    assert client.get('/patients/bad%20id/health/sample').status_code == 422


def test_voice_seam(client):
    body = {'recorded_at': '2026-11-22T12:00:00Z', 'duration_s': 10, 'language': 'en', 'transcript': 'hello', 'summary': 'well'}
    r = client.post('/patients/p/checkins/voice', json=body)
    assert r.status_code == 501
    assert r.json()['detail'] == 'Voice check-in is not built yet (owned by Lucas). This is the agreed request shape.'
    body['recorded_at'] = '2026-11-22T12:00:00'
    assert client.post('/patients/p/checkins/voice', json=body).status_code == 422




def _post(client, at, lat, scenario='normal', patient='p'):
    r = client.post('/locations', json=dict(patient_id=patient, latitude=lat, longitude=0, timestamp=at.isoformat(),
                                            accuracy_m=5, scenario=scenario))
    assert r.status_code == 201


def _enable_clock(at, speed=1.0):
    clock.enabled = True
    clock.reset()
    clock.set(to=at, speed=speed)


def _disable_clock():
    clock.enabled = False
    clock.reset()


def test_health_live_clock_cutoff_is_applied_before_limit(client):
    """Rewinding the clock must still see a reading older than the 200 newest (newer-than-now) rows."""
    noon = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(noon + timedelta(minutes=10))
        _post(client, noon, 0, scenario='wandering')  # the one we want to keep
        later = noon + timedelta(minutes=9)
        for i in range(200):
            _post(client, later + timedelta(milliseconds=i), 0.00001 * (i % 3))
        clock.set(to=noon + timedelta(minutes=1))
        live = client.get('/patients/p/health/live').json()
        assert live['last_reading_at'].startswith('2026-11-22T12:00:00')
        assert live['activity'] == 'wandering'
    finally:
        _disable_clock()


def test_health_live_opens_a_ladder_incident_for_a_sustained_spike(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '0')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    now = datetime.now(timezone.utc)
    assert client.get('/patients/q/alerts').json() == []
    for i in range(3):
        _post(client, now - timedelta(seconds=180 - i * 90), 0, scenario='wandering', patient='q')  # last is now, 3 min of wandering
    incidents = client.get('/patients/q/incidents').json()
    assert len(incidents) == 1
    assert incidents[0]['status'] == 'open' and incidents[0]['stage'] == 'line_sent'
    assert 'sample heart-rate' in incidents[0]['steps'][0]['note']
    alerts = client.get('/patients/q/alerts').json()
    assert len(alerts) == 1 and alerts[0]['kind'] == 'heart_rate'
    assert 'Sample heart-rate alert' in alerts[0]['message']
    assert 'Not from a real device' in alerts[0]['message']
    live = client.get('/patients/q/health/live').json()
    assert live['heart_rate']['above_threshold'] is True
    assert live['alert']['incident_id'] == incidents[0]['id']
    assert live['alert']['mock'] is True and live['alert']['sample'] is True
    # Repeated polls and extra readings do not open a second incident or a second alert.
    for _ in range(3):
        client.get('/patients/q/incidents')
        _post(client, datetime.now(timezone.utc), 0, scenario='wandering', patient='q')
    assert [i['id'] for i in client.get('/patients/q/incidents').json()] == [incidents[0]['id']]
    assert len(client.get('/patients/q/alerts').json()) == 1
    assert client.get('/patients/bad%20id/health/live').status_code == 422


def test_health_live_debounce_then_fire(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '30')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        for i in range(3):
            _post(client, t0 - timedelta(seconds=180 - i * 90), 0, scenario='wandering')  # last is t0
        assert client.get('/patients/p/incidents').json() == []
        clock.set(to=t0 + timedelta(seconds=30))
        _post(client, t0 + timedelta(seconds=30), 0, scenario='wandering')
        incidents = client.get('/patients/p/incidents').json()
        assert len(incidents) == 1 and incidents[0]['status'] == 'open'
    finally:
        _disable_clock()


def test_health_live_attaches_to_an_open_zone_exit_and_does_not_add_an_alert(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '0')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    client.put('/patients/p/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
    now = datetime.now(timezone.utc)
    _post(client, now - timedelta(seconds=240), 0)
    for i in range(4):
        _post(client, now - timedelta(seconds=180 - i * 60), 0.003 + i * 0.0001)  # last is now, 3 min outside
    incidents = client.get('/patients/p/incidents').json()
    alerts = client.get('/patients/p/alerts').json()
    assert len(incidents) == 1
    assert all(a['kind'] == 'zone' for a in alerts)
    alert_ids = [a['id'] for a in alerts]
    steps = incidents[0]['steps']
    assert any(s['kind'] == 'health' for s in steps)
    health = next(s for s in steps if s['kind'] == 'health')
    assert 'Sample heart-rate alert' in health['note'] and 'Not from a real device' in health['note']
    assert health['deliveries']
    # Repeated evaluations are idempotent: still one incident, same alerts, one health step.
    for _ in range(3):
        client.get('/patients/p/incidents')
        _post(client, datetime.now(timezone.utc), 0.004, scenario='normal')
    later = client.get('/patients/p/incidents').json()
    assert [i['id'] for i in later] == [incidents[0]['id']]
    assert [a['id'] for a in client.get('/patients/p/alerts').json()] == alert_ids
    assert sum(1 for s in later[0]['steps'] if s['kind'] == 'health') == 1
    live = client.get('/patients/p/health/live').json()
    assert live['alert']['source'] == 'attached' and live['alert']['incident_id'] == incidents[0]['id']


def test_health_live_stale_data_never_opens_an_incident(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '0')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '0')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        # Just left the 'wandering' path: HR has not ramped yet. Three minutes later, without a
        # new reading, the number would have climbed over the threshold — but the signal is stale.
        _post(client, t0, 0, scenario='wandering')
        clock.set(to=t0 + timedelta(seconds=180))
        assert client.get('/patients/p/incidents').json() == []
        live = client.get('/patients/p/health/live').json()
        assert live['stale'] is True
        assert live['heart_rate']['above_threshold'] is False  # frozen at the last reading
        assert client.get('/patients/p/alerts').json() == []
    finally:
        _disable_clock()


def test_health_live_cooldown_blocks_a_second_incident(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '0')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '120')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        for i in range(3):
            _post(client, t0 - timedelta(seconds=180 - i * 90), 0, scenario='wandering')
        first = client.get('/patients/p/incidents').json()
        assert len(first) == 1
        rid = first[0]['id']
        assert client.post(f'/patients/p/incidents/{rid}/found', json={'by': 'Nam'}).status_code == 200
        clock.set(to=t0 + timedelta(seconds=30))
        _post(client, t0 + timedelta(seconds=30), 0, scenario='wandering')
        assert [i['id'] for i in client.get('/patients/p/incidents').json() if i['status'] == 'open'] == []
        clock.set(to=t0 + timedelta(seconds=150))
        _post(client, t0 + timedelta(seconds=150), 0, scenario='wandering')
        open_ids = [i['id'] for i in client.get('/patients/p/incidents').json() if i['status'] == 'open']
        assert len(open_ids) == 1 and open_ids[0] != rid
    finally:
        _disable_clock()


def _line_waves(incident):
    """Steps that queued LINE deliveries to the family, and the total LINE deliveries."""
    waves = [s for s in incident['steps'] if any(d['channel'] == 'line' for d in s['deliveries'])]
    return waves, sum(1 for s in waves for d in s['deliveries'] if d['channel'] == 'line')


def test_health_long_spike_sends_exactly_one_line_wave(client, monkeypatch):
    """R2-N1: a spike that outlasts the debounce several times must not re-notify the family."""
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '30')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        for i in range(3):
            _post(client, t0 - timedelta(seconds=180 - i * 90), 0, scenario='wandering')
        for s in range(5, 301, 5):  # 5 minutes of fresh above-threshold readings, polling as the app does
            clock.set(to=t0 + timedelta(seconds=s))
            _post(client, t0 + timedelta(seconds=s), 0, scenario='wandering')
            client.get('/patients/p/incidents')
        incidents = client.get('/patients/p/incidents').json()
        assert len(incidents) == 1
        waves, deliveries = _line_waves(incidents[0])
        recipients = [r for r in client.get('/patients/p/recipients').json()['recipients'] if 'line' in r['channels']]
        assert len(waves) == 1, [w['kind'] for w in waves]
        assert deliveries == len(recipients) >= 1
        assert not any(st['kind'] == 'health' for st in incidents[0]['steps'])
    finally:
        _disable_clock()


def test_health_attach_to_zone_exit_adds_one_wave_only(client, monkeypatch):
    """Zone-exit wave + exactly one health wave, however long the spike lasts."""
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '30')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        client.put('/patients/p/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
        _post(client, t0 - timedelta(seconds=240), 0)
        for i in range(4):
            _post(client, t0 - timedelta(seconds=180 - i * 60), 0.003 + i * 0.0001)
        for s in range(5, 301, 5):
            clock.set(to=t0 + timedelta(seconds=s))
            _post(client, t0 + timedelta(seconds=s), 0.004)
            client.get('/patients/p/incidents')
        incidents = client.get('/patients/p/incidents').json()
        assert len(incidents) == 1
        waves, _ = _line_waves(incidents[0])
        assert [w['kind'] for w in waves] == ['line', 'health']
    finally:
        _disable_clock()


def test_health_live_does_not_claim_family_alerted_during_debounce(client, monkeypatch):
    """R2-N2: an open zone-exit incident plus an above-threshold HR still debouncing is not 'family alerted'."""
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '30')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        client.put('/patients/p/safe-zones', json={'zones': [{'name': 'Home', 'latitude': 0, 'longitude': 0, 'radius_m': 100}]})
        _post(client, t0 - timedelta(seconds=240), 0)
        for i in range(4):
            _post(client, t0 - timedelta(seconds=180 - i * 60), 0.003 + i * 0.0001)
        incidents = client.get('/patients/p/incidents').json()
        assert len(incidents) == 1 and not any(s['kind'] == 'health' for s in incidents[0]['steps'])
        live = client.get('/patients/p/health/live').json()
        assert live['heart_rate']['above_threshold'] is True
        assert live['alert'] is None
        clock.set(to=t0 + timedelta(seconds=30))
        _post(client, t0 + timedelta(seconds=30), 0.004)
        client.get('/patients/p/incidents')
        assert client.get('/patients/p/health/live').json()['alert']['source'] == 'attached'
    finally:
        _disable_clock()


def test_b2_found_restarts_the_hr_cooldown_and_a_walk_that_keeps_going_opens_nothing(client, monkeypatch):
    """B2 guard: after Found the demo keeps ticking 'wandering' readings. No new heart-rate incident may open until
    the cooldown has run from found_at, and none at all once she is placed Home (the console does that on Found)."""
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '30')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '600')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)

    def tick(seconds, scenario='wandering'):
        clock.set(to=t0 + timedelta(seconds=seconds))
        _post(client, t0 + timedelta(seconds=seconds), 0, scenario=scenario)
        return [i for i in client.get('/patients/p/incidents').json() if i['status'] == 'open']

    try:
        _enable_clock(t0)
        for i in range(3):
            _post(client, t0 - timedelta(seconds=180 - i * 90), 0, scenario='wandering')
        for s in range(5, 61, 5):
            tick(s)
        first = client.get('/patients/p/incidents').json()
        assert len(first) == 1
        # Found 400 s after the raise: the old rule (cooldown from the raise) would re-open at +600 s, 200 s later.
        for s in range(65, 401, 5):
            tick(s)
        assert client.post(f'/patients/p/incidents/{first[0]["id"]}/found', json={'by': 'Nam'}).status_code == 200
        for s in range(405, 400 + 600, 5):  # the walk keeps going for the whole new cooldown
            assert tick(s) == [], f'a new incident opened {s - 400} s after Found'
        assert len(client.get('/patients/p/incidents').json()) == 1
    finally:
        _disable_clock()


def test_b2_placing_her_home_after_found_means_no_new_incident_ever(client, monkeypatch):
    monkeypatch.setenv('SAFEZONE_HR_DEBOUNCE_S', '0')
    monkeypatch.setenv('SAFEZONE_HR_COOLDOWN_S', '120')
    t0 = datetime(2026, 11, 22, 12, 0, tzinfo=timezone.utc)
    try:
        _enable_clock(t0)
        for i in range(3):
            _post(client, t0 - timedelta(seconds=180 - i * 90), 0, scenario='wandering')
        first = client.get('/patients/p/incidents').json()
        assert len(first) == 1
        assert client.post(f'/patients/p/incidents/{first[0]["id"]}/found', json={'by': 'Nam'}).status_code == 200
        for s in range(5, 1200, 5):  # resting readings, as the console posts once she is Home
            clock.set(to=t0 + timedelta(seconds=s))
            _post(client, t0 + timedelta(seconds=s), 0, scenario='normal')
            client.get('/patients/p/incidents')
        assert len(client.get('/patients/p/incidents').json()) == 1
    finally:
        _disable_clock()
