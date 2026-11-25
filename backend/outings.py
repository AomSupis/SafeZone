"""Outing rules: a planned visit that opens an extra zone for a time window, pauses the
left-safe-zone alert while the companion says they are travelling, and asks the companion to
check in. Pure functions only; main.py owns storage and the API."""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

OPEN_BEFORE = timedelta(minutes=15)
CLOSE_AFTER = timedelta(minutes=30)
CHECKIN_GRACE = timedelta(minutes=10)
WEEK = timedelta(days=7)
UTC = timezone.utc


def parse(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(UTC)


def iso(moment):
    return moment.astimezone(UTC).isoformat(timespec='seconds')


def occurrences(outing, now):
    """(start, end) pairs worth considering around `now`. Weekly outings keep their local clock time."""
    start, end = parse(outing['start_utc']), parse(outing['end_utc'])
    if outing['repeat'] != 'weekly':
        return [(start, end)]
    local, length = start.astimezone(ZoneInfo(outing['tz'])), end - start
    first = max(0, int((now - start) / WEEK) - 1)
    return [((local + k * WEEK).astimezone(UTC), (local + k * WEEK).astimezone(UTC) + length) for k in range(first, first + 4)]


def _extension(events, start):
    key = iso(start)
    return timedelta(minutes=sum(int(e['note'] or 0) for e in events if e['occurrence_start'] == key and e['kind'] == 'extended'))


def current_occurrence(outing, events, now):
    found = [(s, e + _extension(events, s)) for s, e in occurrences(outing, now)]
    for s, e in found:
        if s - OPEN_BEFORE <= now <= e + CLOSE_AFTER:
            return s, e
    future = [c for c in found if c[0] - OPEN_BEFORE > now]
    return min(future) if future else found[-1]


def status(outing, events, now):
    """Everything the apps need to know about one outing at time `now` (a timezone-aware datetime)."""
    start, end = current_occurrence(outing, events, now)
    key = iso(start)
    mine = sorted((e for e in events if e['occurrence_start'] == key), key=lambda e: e['timestamp'])
    kinds = {e['kind'] for e in mine}
    cancelled = bool(outing.get('cancelled_at')) or 'cancelled' in kinds
    ended = 'ended' in kinds
    live = not cancelled and not ended
    close = end + CLOSE_AFTER
    travel = timedelta(minutes=outing['travel_min'])

    def last(kind, only=None):
        hits = [parse(e['timestamp']) for e in mine if e['kind'] == kind and (only is None or only(e))]
        return max(hits) if hits else None

    departed, arrived = last('departed'), last('arrived')
    on_way = departed is not None and (arrived is None or arrived < departed)
    travel_active = live and on_way and departed <= now < departed + travel
    not_arrived = live and on_way and now >= departed + travel and now <= close
    zone_open = live and start - OPEN_BEFORE <= now <= close

    if cancelled:
        phase = 'cancelled'
    elif ended:
        phase = 'ended'
    elif travel_active:
        phase = 'travelling'
    elif not_arrived:
        phase = 'not_arrived'
    elif now < start - OPEN_BEFORE:
        phase = 'upcoming'
    elif now > close:
        phase = 'closed'
    elif now > end:
        phase = 'overdue'
    elif now < start:
        phase = 'starting'
    else:
        phase = 'at_destination'

    responses = [e for e in mine if e['kind'] in ('ok', 'need_help', 'cannot_see') or (e['kind'] == 'arrived' and e['note'] == 'tap')]
    last_response = responses[-1] if responses else None
    checkin = None
    interval = outing['checkin_interval_min']
    if interval and phase in ('at_destination', 'overdue'):
        base = max([start] + [parse(e['timestamp']) for e in responses])
        due = base + timedelta(minutes=interval)
        state = 'waiting' if now < due else 'due' if now < due + CHECKIN_GRACE else 'missed'
        checkin = {'due_at': iso(due), 'status': state}
    help_kind = last_response['kind'] if last_response and last_response['kind'] in ('need_help', 'cannot_see') else None
    return {
        'id': outing['id'], 'title': outing['title'], 'place_name': outing['place_name'],
        'latitude': outing['latitude'], 'longitude': outing['longitude'], 'radius_m': outing['radius_m'],
        'repeat': outing['repeat'], 'tz': outing['tz'], 'companion_name': outing['companion_name'],
        'companion_token': outing['companion_token'], 'companion_connected': bool(outing['companion_line_user_id']),
        'checkin_interval_min': interval, 'travel_min': outing['travel_min'],
        'occurrence_start': key, 'start': key, 'end': iso(end), 'opens_at': iso(start - OPEN_BEFORE), 'closes_at': iso(close),
        'phase': phase, 'zone_open': zone_open, 'travel_active': travel_active,
        'travel_until': iso(departed + travel) if travel_active else None,
        'checkin': checkin, 'help': help_kind,
        'last_response': {'kind': last_response['kind'], 'at': last_response['timestamp']} if last_response else None,
    }


def outing_zone(outing):
    """The temporary circular zone an open outing adds to the patient's safe zones."""
    return {'shape': 'circle', 'name': outing['place_name'], 'latitude': outing['latitude'],
            'longitude': outing['longitude'], 'radius_m': outing['radius_m'], 'temporary': True, 'outing_id': outing['id']}


def due_prompts(outing, events, now):
    """Prompts the companion should receive now, skipping any already sent (keys live in 'prompted' events)."""
    st = status(outing, events, now)
    if st['phase'] in ('cancelled', 'ended', 'closed'):
        return []
    sent = {e['note'] for e in events if e['kind'] == 'prompted' and e['occurrence_start'] == st['occurrence_start']}
    mine = [e for e in events if e['occurrence_start'] == st['occurrence_start']]
    start = parse(st['start'])
    prompts = []
    if not any(e['kind'] == 'departed' for e in mine) and start - timedelta(minutes=outing['travel_min']) <= now <= parse(st['end']):
        prompts.append(('depart', 'depart'))
    autos = [e for e in mine if e['kind'] == 'arrived' and e['note'] == 'auto']
    if autos and not any(e['kind'] in ('ok', 'need_help', 'cannot_see') or (e['kind'] == 'arrived' and e['note'] == 'tap')
                         for e in mine if e['timestamp'] >= autos[-1]['timestamp']):
        prompts.append(('arrive', 'arrive:' + autos[-1]['timestamp']))
    if st['checkin'] and st['checkin']['status'] in ('due', 'missed'):
        prompts.append(('checkin', 'checkin:' + st['checkin']['due_at']))
        if st['checkin']['status'] == 'missed':
            prompts.append(('reminder', 'reminder:' + st['checkin']['due_at']))
    return [{'kind': kind, 'key': key} for kind, key in prompts if key not in sent]
