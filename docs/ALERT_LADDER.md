# Alert ladder (backend)

Zone exit → **LINE alert** to the care circle → if nobody replies in time, **phone call** to the first
phone contact → **Found** closes it for everyone. On this branch every send is a **mock**: deliveries are
recorded as `mock_recorded` with "mock, nothing was sent" / "mock, nothing was dialled". Nothing is sent
or dialled. The real LINE client is Sara's; it plugs into the notifier seam below.

## Modules (`backend/ladder/`)

| File | What it holds |
|---|---|
| `states.py` | `State` (`line_sent`, `replied`, `calling`, `found`), `Event` (`reply`, `call_timeout`, `found`), the `TRANSITIONS` table, `transition()` (raises `IllegalTransition`), `allowed_events()`. Pure, no I/O. |
| `models.py` | `Recipient`, `AlertMessage`, `DeliveryResult`, `Channel`, `DeliveryStatus`, `DEFAULT_RECIPIENTS` (placeholders Nok and Nam, with no contact details). |
| `notifier.py` | `Notifier` protocol, `MockLineNotifier`, `MockCallNotifier`, `Notifiers`, `load_notifiers()`: **the seam**. |
| `store.py` | Tables: `incidents`, `incident_steps`, `recipients`, `incident_deliveries`. Migrates a round-1 DB by adding `incidents.state`. |
| `service.py` | `open_for_exit`, `escalate_due`, `reply`, `mark_found`, `dispatch_pending`, `render`. Every state change goes through `transition()`. |

## State machine

```
            reply                      reply
 line_sent ───────► replied ◄──────────────── calling
     │  └──────────── call_timeout ──────────►  │
     │ found               │ found              │ found
     └────────────────────►found◄───────────────┘
```

Allowed: line_sent→replied, line_sent→calling (timeout), line_sent→found, replied→replied (another relative
replies), replied→found, calling→replied, calling→found. Everything else is illegal: the API answers 409
`Cannot <event> an incident that is <state>`. Found is idempotent: a second Found returns 200 with the same
JSON and writes nothing.

- One incident per patient at a time. More exits while it is open add alerts, not incidents.
- Timeout: `SAFEZONE_CALL_AFTER_S` (default 300 s: long enough for the heart-rate LINE step to land first, see "Stage order") on the API clock, so the demo clock speeds it up. The call
  step is stamped at exactly `line.at + timeout`. Escalation runs whenever incidents are read (the dashboard
  polls every 2 s) or on `POST /patients/{id}/incidents/escalate` (for a scheduler).
- Reply: `POST .../incidents/{iid}/reply {"by"}`. Acknowledging the alert on the dashboard also counts as a reply (`by: "dashboard"`).
- Found: `POST .../incidents/{iid}/found {"by"}` closes the incident and acknowledges every alert of that patient up to now.

## Recipients and delivery records

- `GET/PUT /patients/{id}/recipients`: name, relation, channels (`line`, `call`), optional `line_user_id` / `phone`,
  priority. Demo mode only (404 otherwise; personal data). When none are set, the placeholders are used and `placeholder: true`.
- Each step stores one delivery per recipient: the LINE step goes to everyone with `line`; the call step goes to the
  first recipient (lowest priority number) with `call`. Status: `pending` → `mock_recorded` | `sent` | `failed` | `skipped`.
- `dispatch_pending()` reads pending deliveries under the DB lock, calls notifiers **outside** it, then writes
  each result. A notifier that raises is recorded as `failed` with only the exception class name, so no token leaks.

## Sending (off the request path)

Requests never talk to a notifier. `POST /locations` and the incident routes write steps and `pending`
deliveries under the lock, then call `dispatcher.kick()` and return. One background thread
(`ladder/dispatcher.py`) runs `service.dispatch_pending()`: it reads pending deliveries under the lock,
calls the notifier with the lock released, then writes the result. A slow or hanging LINE API therefore
can't hold up GPS readings.

Just before each send it re-checks the incident. A delivery queued before Found is marked `skipped`
("closed (Found) first"); a call delivery queued before someone replied is marked `skipped`
("someone replied before the call"). Nothing stale goes out.

**Run a single uvicorn worker** (the default; don't pass `--workers N`). The lock and the sender thread
are per process, so several workers would each pick up and send the same pending deliveries.

## Plugging in the real LINE client (Sara)

1. Write a factory that returns an object with `channel = 'line'` and
   `send(recipient: Recipient, message: AlertMessage) -> DeliveryResult`. Never raise; return
   `DeliveryResult('sent', '...', provider_ref)` or `DeliveryResult('failed', '...')`.
2. Start the API with `SAFEZONE_LINE_NOTIFIER=your_module.path:make_notifier`. Anything other than `mock` or
   `module:factory` stops the API at startup, and so does a factory whose `channel` is wrong.
3. With a non-mock notifier the steps lose the "(mock, nothing was sent)" label, and `mock` in the incident JSON
   becomes false. `SAFEZONE_CALL_NOTIFIER` works the same way for calls; keep it on `mock` (never dial on stage).

## Incident JSON

`GET /patients/{id}/incidents?status=open|found|all` (list, newest first) and `GET .../incidents/{iid}`:

```json
{"id": 1, "patient_id": "patient_001", "alert_id": 7, "status": "open", "state": "calling", "stage": "calling",
 "opened_at": "...", "found_at": null, "found_by": null, "call_due_at": null, "call_after_s": 300, "mock": true,
 "allowed_actions": ["reply", "found"],
 "steps": [{"kind": "line", "at": "...", "delivery": "mock", "note": "LINE alert to the care circle (mock, nothing was sent)", "by": null,
            "deliveries": [{"recipient_id": "nok", "recipient_name": "Nok", "channel": "line", "status": "mock_recorded",
                            "detail": "mock, nothing was sent", "provider_ref": null, "updated_at": "..."}]},
           {"kind": "call", "at": "...", "delivery": "mock", "note": "Automated phone call to the first contact (mock, nothing was dialled)", "by": null, "deliveries": ["..."]}]}
```

TypeScript types: `Incident`, `IncidentStep`, `Delivery`, `Recipient` in `frontend/lib/api.ts`.
The caregiver app's zone-alert screen shows the steps and a **Found** button (`components/caregiver/Alerts.tsx`).
Sara owns the final Found UI and LINE mock visual; this is a working placeholder she can restyle.


## Sample heart-rate alerts

A sustained sample heart-rate spike uses the **same incident ladder** (LINE → call → Found). There is no second alert system.

- **Threshold:** `clamp(resting_bpm + SAFEZONE_HR_MARGIN_BPM, FLOOR, CEILING)`. Defaults: margin 40, floor 100, ceiling 150.
  The sample resting rate in the demo is 58–78 bpm. Adding 40 bpm is a clear elevation without waiting for a
  clinical emergency zone. The floor stops a very low resting rate from warning in the 90s (walking should not
  alert); the ceiling is a safety cap. Both, and the margin, are configurable by env. There is no fixed 110 bpm.
- **Debounce and cooldown:** the spike must stay above the threshold for `SAFEZONE_HR_DEBOUNCE_S` (default 30 s)
  on the API clock (so the demo clock speeds it up). After an incident is opened or a health step is attached,
  `SAFEZONE_HR_COOLDOWN_S` (default 600 s) must pass before a **new** incident can open. Attaching to an already
  open incident is once-only (idempotent).
- **Stale data never alerts.** The signal-lost window is the same as Home (`8 s` in demo mode, `30 s` otherwise,
  multiplied by the demo clock speed). The live HR number also freezes at the last reading so it cannot climb
  during a lost signal.
- **Idempotency:** one open incident per patient, as before. If a zone-exit incident is already open, the HR
  spike attaches a `health` step and queues one round of LINE deliveries on that incident; it does not open a
  second incident and does not add a second alert row. Repeated evaluations never duplicate the step.
- **When it runs:** on each GPS ingest (`POST /locations`) and whenever incidents are listed or escalated
  (the caregiver app's poll). `GET /patients/{id}/health/live` is read-only, so closing the Health tab does not
  stop evaluation as long as readings (or the dashboard poll) continue.
- **Labelling:** a new incident uses alert `kind=heart_rate` and a message that starts with "Sample heart-rate
  alert" and "Not from a real device." The LINE step note says the same. The Health tab warning names who was
  alerted from the incident (`Family alerted on LINE`, plus the usual mock wording when notifiers are mocks).
- **Patient wording (confirmed with Junyi, 00:58):** the patient's "My health" screen and the caregiver Health tab are the same component
  (`HealthCards`), so the patient sees the heart-rate warning with the same wording as the caregiver ("Heart rate above N bpm",
  "Sample data, not from a real device.", and the same "Family alerted on LINE" line once a LINE step exists, in EN and TH). Deliberately not softened for the patient.
- **Zone exit while another incident is open (N3):** if the heart rate or the care companion opened the incident first, a later zone exit stores
  its alert and attaches one `zone_exit` LINE step (one wave) to that incident. No second incident, and no second wave if the exit itself
  opened the incident or the incident already has a `zone_exit` step. Covered in both orders by `backend/tests/test_zone_exit_attach.py`.

## Stage order (zone LINE, then heart-rate LINE, then the call)

Junyi's stage order is: the zone-exit LINE alert, then the sample heart-rate LINE step, then the mock phone call.
With the shipped defaults, measured on the demo clock (`backend/tests/test_stage_order.py`, at 1x and 10x):

| Demo time after she leaves the zone | What happens |
|---|---|
| 0 s | zone-exit incident opens, LINE step (mock) to the care circle |
| about 165-170 s | the sample heart rate has ramped past the threshold (about 125 s of wandering) and stayed there for the 30 s debounce: heart-rate LINE step attaches to the same incident |
| 300 s | no reply within `SAFEZONE_CALL_AFTER_S` (default 300): mock phone-call step |

Why it holds: the heart rate ramps over `RAMP_S` = 180 s (`health_live.py`), `SAFEZONE_HR_DEBOUNCE_S` is 30 s, and the call
timeout is 300 s, so the heart-rate step lands about two minutes before the call. If `SAFEZONE_CALL_AFTER_S` is set to 120 (the old default) the call comes first.

Demo speed and reading rate: in the `/demo` console press **Reset demo**, pick a speed, then place Mum outside the zone (for example the
**Chukdon Market** button). The console posts a reading about once per real second, so a reading arrives every 5, 20 or 60 demo seconds at
5x, 20x or 60x. That is always inside the signal-lost window (8 demo seconds times the speed), so the heart rate keeps ramping.
Measured through the real console (a headless run of the console on a throwaway database, mock notifiers; real seconds after she is placed outside):

| Console speed | zone LINE | heart-rate LINE | call |
|---|---|---|---|
| 5x (use this to narrate) | 0 s | about 33 s | about 60 s |
| 20x (a quick run) | 0 s | about 9 s | about 15 s |
| 60x | 0 s | about 3 s | about 5 s |

The order is the same at every speed, with one zone LINE wave, one heart-rate LINE wave and one call. At 1x it takes about 2.8 real minutes
to the heart-rate step (`test_stage_order.py` covers 1x and 10x on the demo clock).

## Care-companion help alerts (`care_help`)

If the person tells the care companion she needs help (for example "I need help", "I'm lost", "chest pain",
"ช่วยด้วย", "หลงทาง"), the family hears about it through this same ladder. There is no second alert system.

- **Open incident:** one `care_help` step is attached to it, with one round of LINE deliveries (like the heart-rate step). No second incident.
- **No open incident:** one incident opens from an alert with `kind=care_help` (label: "Care companion help request"), and the usual
  LINE → call → Found ladder runs. If the zone or the heart rate trips afterwards, it joins this incident the usual way.
- **Idempotent and debounced:** at most one `care_help` wave per incident (an incident that a help request opened never gets another),
  and no new help alert for `SAFEZONE_HELP_COOLDOWN_S` (default 600 s, on the API clock) after the last one. Repeating the phrase does nothing.
  "No second LINE wave" is read as: one wave per kind per incident, never a second incident.
- **Same for every path:** the check runs on the person's own words before the engine is chosen, so the scripted, OpenAI and realtime-voice
  paths behave identically, and a model failure cannot hide a help request. The assistant's words never trigger it.
- **Needs a location reading:** an alert row needs a GPS reading that has no alert yet (`alerts.location_id` is unique). If there is none, the
  request waits (up to 10 min) and is retried on the next GPS reading or incident poll. It attaches straight away to an open incident.
- **Privacy:** her words are not copied into the alert or the LINE text. The family sees only that she asked for help; she still chooses whether to share the conversation.
- **Limits:** detection is a plain phrase list (EN and TH) with a simple "no / not / ไม่" check just before the phrase. It will miss help requests that use other words
  and can fire on a phrase that was not one. It is a prompt to call her, not a clinical judgement.
