"""Alert-ladder checks for scripts/prestage-check.sh. Talks to a running API; standard library only.

  opened             one open incident in line_sent with a mock LINE step delivered to every LINE recipient
  escalate-and-find  (API in demo mode) jump the demo clock past the call timeout -> calling with a mock call
                     delivery; Found twice -> identical result, closed, every alert acknowledged; reply after -> 409
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from typing import Any

API = os.environ['API']
PATIENT = os.environ['PATIENT']
BAD = 0


def call(method: str, path: str, body: Any = None) -> tuple[int, Any]:
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(API + path, data=data, method=method,
                                     headers={'Content-Type': 'application/json'} if data else {})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read() or b'null')


def check(passed: bool, text: str) -> None:
    global BAD
    print(('  ok   ' if passed else '  FAIL ') + text)
    BAD += not passed


def open_incidents() -> list[dict[str, Any]]:
    status, items = call('GET', f'/patients/{PATIENT}/incidents?status=open')
    check(status == 200, f'GET incidents -> {status}')
    return items if status == 200 else []


def settled_open_incidents() -> list[dict[str, Any]]:
    """Open incidents once the background sender has settled every delivery (it runs off the request path)."""
    deadline = time.monotonic() + 5
    while True:
        status, items = call('GET', f'/patients/{PATIENT}/incidents?status=open')
        pending = [d for i in items for s in i['steps'] for d in s['deliveries'] if d['status'] == 'pending'] if status == 200 else []
        if not pending or time.monotonic() > deadline:
            return open_incidents()
        time.sleep(0.1)


def opened() -> None:
    items = settled_open_incidents()
    check(len(items) == 1, f'exactly one open incident (got {len(items)})')
    if not items:
        return
    incident = items[0]
    check(incident['state'] == 'line_sent', f"state line_sent (got {incident['state']})")
    line = [s for s in incident['steps'] if s['kind'] == 'line']
    check(len(line) == 1, 'one LINE step')
    deliveries = line[0]['deliveries'] if line else []
    check(bool(deliveries) and all(d['status'] == 'mock_recorded' and d['channel'] == 'line' for d in deliveries),
          f'LINE step delivered to {len(deliveries)} recipient(s) as mock_recorded (nothing sent)')
    check(incident['call_due_at'] is not None, f"call due at {incident['call_due_at']}")


def escalate_and_find() -> None:
    items = open_incidents()
    if len(items) != 1:
        check(False, 'one open incident before escalation')
        return
    incident = items[0]
    due = datetime.fromisoformat(incident['call_due_at'])
    status, _ = call('POST', '/demo/clock', {'to': (due + timedelta(seconds=1)).isoformat()})
    check(status == 200, f'demo clock moved past the call timeout -> {status}')
    call('GET', f"/patients/{PATIENT}/incidents/{incident['id']}")   # this read escalates and queues the call
    time.sleep(0.5)                                                   # let the background sender settle it
    status, incident = call('GET', f"/patients/{PATIENT}/incidents/{incident['id']}")
    check(status == 200 and incident['state'] == 'calling', f"state calling after timeout (got {incident.get('state')})")
    calls = [s for s in incident['steps'] if s['kind'] == 'call']
    check(len(calls) == 1 and datetime.fromisoformat(calls[0]['at']) == due, 'exactly one call step, at the due time')
    deliveries = calls[0]['deliveries'] if calls else []
    check(len(deliveries) == 1 and deliveries[0]['status'] == 'mock_recorded' and deliveries[0]['channel'] == 'call',
          'call step: one mock delivery to the first phone contact (nothing dialled)')
    path = f"/patients/{PATIENT}/incidents/{incident['id']}/found"
    first = call('POST', path, {'by': 'prestage'})
    second = call('POST', path, {'by': 'prestage'})
    check(first[0] == 200 and first[1]['state'] == 'found', f'Found -> {first[0]}, state {first[1].get("state")}')
    check(second == first, 'Found twice: same status and identical JSON')
    check(sum(s['kind'] == 'found' for s in first[1]['steps']) == 1, 'one found step')
    status, alerts = call('GET', f'/patients/{PATIENT}/alerts')
    check(status == 200 and alerts and all(a['acknowledged_at'] for a in alerts), 'every alert closed for everyone')
    check(open_incidents() == [], 'no open incidents left')
    status, _ = call('POST', f"/patients/{PATIENT}/incidents/{incident['id']}/reply", {'by': 'late'})
    check(status == 409, f'reply after Found -> {status} (illegal transition)')


if __name__ == '__main__':
    {'opened': opened, 'escalate-and-find': escalate_and_find}[sys.argv[1]]()
    sys.exit(1 if BAD else 0)
