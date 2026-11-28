# SafeZone — GPS Tracking and Geofencing Foundation

SafeZone is for people living with memory or cognitive difficulties, including dementia, after a stroke or from medication side effects, and the families who care for them.

**Demo only.** Uses synthetic GPS coordinates. Not a medical device, emergency system, or secure patient-tracking product. No authentication is provided in this prototype. Do not insert real personal/location data.

## What works
- Python simulator creates `normal`, `deviation`, and `wandering` GPS traces near the demo home in Mueang Kanchanaburi (moved from London route templates, which the offline ML datasets still use).
- FastAPI validates, receives, and stores GPS points in SQLite.
- Next.js + MapLibre dashboard polls the API every 2 seconds, draws a historical route, and moves the patient marker.
- The latest GPS timestamp and scenario are shown; a stale GPS reading is flagged.
- Patient-specific circular safe zones, persisted risk assessments, and map boundaries are supported.

## Requirements
- Python 3.10+ (3.11/3.12 recommended)
- Node.js 20+
- Internet access for installing packages and loading the basemap tiles.

## Quick start (3 terminal windows)

**Terminal 1 — Backend**
```bash
cd backend
python -m venv .venv
# On Windows: .venv\\Scripts\\activate
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn main:app --reload --port 8000
```
View API docs: http://localhost:8000/docs

**Terminal 2 — Dashboard**
```bash
cd frontend
npm install
npm run dev
```
Open http://localhost:3000

**Terminal 3 — Simulator**
```bash
python simulator/simulate.py --scenario normal --interval 1
```
Run from the repository root. Change scenario to `deviation` or `wandering`. Use `--repeat` to loop endlessly, or `--interval 0.2` for a fast demo.

## Configuration and deploy
Environment variables, Vercel setup and the rules for putting the API behind a URL are in
[docs/DEPLOY.md](docs/DEPLOY.md). Templates: `backend/.env.example`, `frontend/.env.example`.
Before going on stage run `scripts/prestage-check.sh` (one command: fresh DB, both apps, wandering smoke test).

## Test without the dashboard
```bash
curl http://localhost:8000/health
curl http://localhost:8000/patients/patient_001/history
curl http://localhost:8000/patients/patient_001/location
```

## Next steps
1. Add external notification delivery for geofence review events.
2. Engineer route features from GPS history.
3. Train Isolation Forest on normal simulated trajectories.
4. Train a Markov route-transition predictor.
5. Validate on unseen simulated trips and later representative consented real-world data.
6. Before deploying to real users: add authentication, role-based authorization, secure transport/storage, data retention and audit controls, and clinical/regulatory review.

## Why SQLite for now?
SQLite needs no extra service. When building geographical queries and real-world scale, switch to PostgreSQL + PostGIS and an indexed spatial column. Keep the REST API contract unchanged.

## Configure a safe zone

Run this before starting the simulator (or use the interactive API docs):

```bash
curl -X PUT http://localhost:8000/patients/patient_001/safe-zones \
  -H 'Content-Type: application/json' \
  -d '{"zones":[{"name":"Familiar neighbourhood","latitude":14.019,"longitude":99.5305,"radius_m":300}]}'
```

PUT replaces the patient's complete zone configuration. Send `{"zones":[]}` to remove
all zones. Up to 20 circular zones are supported, with radii greater than zero and
at most 100 km. The dashboard draws dashed green boundaries and lists zone names.
The normal simulator route stays within this example zone; the deviation scenario
leaves it. Zones are configured through the API, not through a map editor.

## Risk API and semantics

| Method | Endpoint | Purpose |
|---|---|---|
| PUT | `/patients/{patient_id}/safe-zones` | Replace the zone configuration |
| GET | `/patients/{patient_id}/safe-zones` | Read zones and configuration revision |
| GET | `/patients/{patient_id}/risk` | Latest assessment by observation time; 404 before first assessment |
| GET | `/patients/{patient_id}/risk/history?limit=100` | Assessment history, oldest first (limit 1–2000) |

Existing GPS ingestion payloads and responses remain compatible with the simulator.
Every new reading and its assessment are stored in one SQLite transaction. Existing
GPS records are preserved; they are not backfilled with assessments. Tables are
created automatically. `GPS_DB_PATH` overrides the backend database location.

The pure rules in `backend/geofencing.py` use spherical Haversine distance:

- **LOW / inside:** The reported accuracy circle fits inside at least one zone.
- **REVIEW / outside:** The accuracy circle is completely outside every zone.
  This suggests caregiver review, not an emergency or a probability of danger.
- **UNKNOWN / uncertain:** Accuracy overlaps a boundary.
- **UNKNOWN / unconfigured:** No zones exist for the patient.

Reported GPS accuracy is an estimate, not a guaranteed bound. These rules do not
assess route familiarity, medical condition, road safety, or predict future risk.
Scenario labels are never used to determine risk.

Entry/exit events compare the reading against the last confirmed inside/outside
state for the same configuration. Uncertain readings do not reset that state.
Repeated outside readings do not repeatedly emit exits. Late or equal-time readings
are retained with `out_of_order: true` and do not participate in crossing detection.
Configuration changes reset the baseline and apply to subsequent ingestion; historical
assessments retain their zone snapshots. The dashboard displays the latest reading's crossing and a persistent alert list.
External notification delivery is not included.

GPS history and latest-location endpoints order observations by timestamp, breaking
ties by insertion ID. Risk timestamps are normalized to UTC. The dashboard flags
assessments older than 30 seconds and configuration changes awaiting a new reading.
No numerical risk score is invented; later ML inference can extend the rules module.

## Testing

From the repository root, using the backend virtual environment:

```bash
backend/.venv/bin/python -m pytest backend/tests -q
cd frontend
npm run build
```

Tests use temporary SQLite databases and do not change `backend/gps.db`.
Coverage includes distances, accuracy uncertainty, zone unions, crossings, late and
duplicate observations, configuration changes, patient isolation, validation, CORS,
and transactional rollback.

For an end-to-end demo, configure the example zone, start all three services above,
and run `normal`, then `deviation`. Confirm the green boundary, moving marker,
LOW → REVIEW status, and human-readable reason. Stop the simulator and confirm
stale status after 30 seconds. Basemap loading requires internet access.

For parallel worktrees, use a separate database and server ports for each running
copy. Set `NEXT_PUBLIC_API_URL` before starting/building each dashboard. If a frontend
uses a port other than 3000, add its origin to the backend CORS allowlist.

## Caregiver alerts and acknowledgement

A confirmed inside → outside crossing creates a persistent alert in the same
transaction as the GPS reading and risk assessment. The dashboard polls alerts every
two seconds and offers an **Acknowledge** button. Alerts retain their original
observation time and reason, even after the patient returns or zones change.
Acknowledgement records that the alert was reviewed; it does not mark the patient
safe or modify the risk assessment.

- Repeated outside readings, including uncertain readings between them, do not
  create duplicate alerts. Acknowledgement does not reset this suppression.
- A confirmed return followed by another exit creates a new alert.
- Initial outside readings and the first reading after a configuration change
  remain REVIEW risk but are not exit events and do not generate alerts.
- Late/equal-time readings do not generate exit alerts. Historical crossings from
  before this feature was installed are not backfilled.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/patients/{patient_id}/alerts?limit=100` | Pending alerts first, then acknowledged; newest ID first in each group; limit 1–2000 |
| POST | `/patients/{patient_id}/alerts/{alert_id}/acknowledge` | Record acknowledgement and return the updated alert; safe to retry |

Alert records include `id`, `patient_id`, `location_id`, `timestamp`, `message`, and
nullable `acknowledged_at`. Unknown IDs or IDs belonging to another patient return
404. Acknowledgements persist across restarts. This demo has no authenticated
caregiver identity or access control; patient scoping is not authorization.

For a manual check, run the normal then deviation simulator. Confirm one alert,
acknowledge it, and reload: acknowledgement should persist. Another normal trip
followed by deviation should produce a new pending alert. Alerts are in-dashboard
only; no SMS, email, push, or community messages are sent.

## Planned outings

A caregiver can plan a visit (where, when, with whom). While it is open the destination counts as a safe zone,
and the person with her checks in by tapping a link: no app or account is needed.

- **Zone window:** the destination circle opens 15 minutes before the start and closes 30 minutes after the end
  (plus any extension). The usual zones stay on throughout. Readings are judged at their own timestamp.
- **Travel:** when the companion taps "We're on our way", the left-safe-zone alert is paused for the plan's travel
  time. It ends when she reaches the destination zone, when the companion taps "We've arrived", or when the time
  runs out. After that the normal exit alert applies. Without the tap, nothing is paused.
- **Check-ins:** every 15, 30 or 60 minutes (or off). A reply is `ok`, `need_help` or `cannot_see`. A check-in more
  than 10 minutes late is "missed". The caregiver app turns missed check-ins, help requests, overdue outings and
  "not arrived" into alerts.
- **API:** `POST/GET /patients/{id}/outings`, `PUT /patients/{id}/outings/{outing_id}`,
  `POST .../outings/{outing_id}/events` (`ended`, `extended`, `cancelled`), `POST .../outings/{outing_id}/ask`,
  `POST /patients/{id}/outings/dispatch`, and the companion page endpoints `GET/POST /checkin/{token}`.
  Times are sent with a timezone and stored in UTC; weekly outings keep their local clock time.
- **LINE:** `backend/line_notify.py` pushes prompts through the LINE Messaging API when
  `LINE_CHANNEL_ACCESS_TOKEN` is set (and `SAFEZONE_PUBLIC_URL` points at the frontend). It needs a LINE Official
  Account, and the companion must add it once. Until then nothing is sent; the caregiver copies the check-in link
  (or sends it with the LINE share button). Run `dispatch` every minute or so from a scheduler. Set `LINE_CHANNEL_SECRET` too and point the
  channel's webhook URL at `https://<your-tunnel>/line/webhook` (LINE console > Messaging API > Webhook URL, then
  turn on Use webhook). The webhook checks `X-Line-Signature`, links a companion when they send `join <code>`
  (the code is the outing's companion token), and records taps on the prompt buttons, which are postbacks, so a
  tap happens inside the chat and the bot replies with a confirmation. Handled events are remembered in
  `line_events`, so LINE's redeliveries do nothing twice.
- **Demo only:** the companion link is a secret token in the URL. There is no sign-in, and the API is not secured
  for real patient data.

## Live LINE in the demo

`./scripts/demo.sh` starts everything for a live demo: the API in demo mode, an ngrok tunnel on your static domain,
the LINE webhook (set through the LINE API, so nothing to paste in the console) and the frontend. Put the settings in
a `.env` file in the repo root (see `backend/.env.example`): the channel token and secret, `SAFEZONE_DEMO_LINE_USER_ID`
and `NGROK_DOMAIN`. Add your own LINE as a friend of the Official Account first.

- In demo mode every outing's companion without a LINE account is played by the account in `SAFEZONE_DEMO_LINE_USER_ID`,
  so Yai Boon's, Nurse Mali's and the grandchildren's prompts all arrive on your phone, labelled `[Demo: Yai Boon's LINE]`.
- Prompts go out by themselves. A background loop in the API (every 3 real seconds, on the demo clock) sends whatever
  is due, so speeding the clock up brings the prompts forward. Outside demo mode set `SAFEZONE_AUTO_DISPATCH=1`.
- **The family hears about every tap.** When the companion taps a button (on LINE or the check-in page), every caregiver in the patient's recipients (`/patients/{id}/recipients`, Nok and Nam by default) who gets LINE and has a `line_user_id` gets a short notice, except the companion who tapped: set off, arrived, all fine, taking her home, and `URGENT` for "I need a hand" and "I can't see her". "Not yet" tells nobody. In the demo, caregivers with no LINE account are played by your own LINE: one notice, labelled `[Demo: Nok's and Nam's LINE]`. Each notice counts against the channel's monthly push quota.
- **Send LINE prompt now** in the console sends the card the companion would get at that moment and logs whether it arrived, with LINE's reason if it did not. A line beneath it shows which LINE settings the API has (token, secret, your user ID).
- Tapping a button on your phone records the same event as the in-app buttons. Tick **Tap on my phone** in the demo
  console to stop scenarios tapping for the companion, so the audience sees you do it.
- The free ngrok plan includes one static domain (ngrok dashboard > Domains), so the webhook URL never changes.

## Demo console (map, speed-up and scenarios)

For presentations. A map beside the live caregiver app lets you move the simulated patient, pin a destination and watch her travel there at up to 60x speed.

```bash
SAFEZONE_DEMO=1 uvicorn backend.main:app --reload    # demo mode: lets the API clock run faster
cd frontend && npm run dev                           # then open http://localhost:3000/demo
```

- **Time.** With `SAFEZONE_DEMO=1` every "now" in the API comes from one clock (`backend/clock.py`) that the console can speed up (1x, 5x, 20x, 60x) or pause. Outing windows, check-in grace periods, companion taps and acknowledgements all follow it, and the caregiver app reads the same clock from `GET /demo/clock`. Without the variable the clock is the wall clock and `POST /demo/clock` and `POST /demo/reset` return 404.
- **Map.** Drag the M marker to place her. Click the map to pin a destination, then "Go to destination". The route comes from the public OpenStreetMap routing servers (walking or car) and falls back to a straight line when they are unreachable. Each step is at most 100 m, so a small zone is never skipped over at high speed.
- **Outing and companion.** "Plan outing to destination" creates an outing starting in N minutes, with Nam, Yai Boon, Nurse Mali, the grandchildren or Nok herself. The companion buttons do what the LINE buttons do, so the demo needs no LINE account. "Setting off (in app)" is the in-app version of Leaving, for when the person with Mum cannot tap it.
- **Faults.** Stop, wander off course, lose signal. The app shows "signal lost" after about 8 real seconds without a reading (30 outside demo mode), whatever the speed.
- **Scenarios.** One click resets the demo, plans the outing and plays a scripted run: Saturday merit-making with Nam, a walk to Yai Boon's house, a hospital appointment Nok booked, Nok taking Mum to the market herself, slipping out while Nam is busy, a wrong turn, lost signal, and Yai Boon asking for help. The "What the system did" list shows each phase change and alert.
- **Reset demo** clears readings, alerts and outings for the patient, puts time back to normal, recreates the Home zone and named places, and puts two things in the diary: the weekly Saturday temple trip with Nam and a doctor's appointment on the next Tuesday.
- **The household.** Nok works in Bangkok. Her mother, ยายสาย (shown as แม่ / Mum to Nok, and as นางสาย แซ่ลี้ on her details and when location is shared), lives in the Pak Phraek area of Mueang Kanchanaburi with Nok's sister Nam, who cares for her daily. Nam uses the app. Yai Boon (a friend), Nurse Mali and the grandchildren use LINE only. The places are in `frontend/lib/caregiver/patient.ts`: Phahol Hospital, Chukdon Market and Wat Thewa Sangkharam are real; the home and Yai Boon's house (a 15 minute walk away) are made-up spots on real streets. Names and phone numbers for helpers are placeholders. Set `NEXT_PUBLIC_PATIENT_TZ` (default `Asia/Bangkok`) to change the timezone outing times are shown in.
- No browser needed to check the chain: `node --experimental-strip-types frontend/scripts/demo-headless.mjs temple 120` plays a scenario against a running demo-mode API and prints each phase change.
- Not modelled yet: the journey home. Tapping "Taking her home" ends the outing and closes its zone straight away, so a scenario stops while she is still at the destination.

## Offline datasets for ML experiments

Generate independent synthetic journeys without starting the backend:

```bash
python simulator/generate_dataset.py --output datasets/experiment-001 --seed 42 --train 60 --validation 30 --test 30
```

This writes `train.csv`, `validation.csv`, `test.csv`, and `manifest.json` to a new
directory. Existing directories are never overwritten. Generated `datasets/` files
are ignored by Git. There are no new runtime dependencies or API calls.

- Training contains only normal journeys for future Isolation Forest fitting.
- Validation and test contain normal, deviation, and wandering journeys, balanced
  to within one journey. Each split requires at least three journeys.
- A whole journey belongs to exactly one split. Future feature windows must stay
  within a journey; never randomly split individual GPS points across datasets.
- Each journey varies nominal speed, GPS noise, intermediate waypoints, pauses,
  and (where applicable) stop order or loop direction/count. The same seed and
  configuration reproduce the same files. `--sample-seconds` accepts 1–60 seconds.
- CSV observations contain `journey_id`, synthetic `patient_id`, latitude, longitude,
  timezone-aware timestamp, and reported accuracy. Scenario labels, split membership,
  generation seeds, and journey counts live in the manifest. Do not use IDs, scenario
  labels, split names, or generation metadata as model input features.

These are independent randomized journeys from **shared London route templates**,
not independent real-world populations or unseen geographical routes. Paths are
illustrative straight segments, not road-matched pedestrian routes. Nominal latent
speed varies between 0.7 and 1.5 m/s; GPS noise can produce larger apparent speeds.
Accuracy is approximately the 95% radial radius of the generator's Gaussian noise,
not a real device guarantee. Fixed historical timestamps are for offline analysis;
do not replay them as live readings without retiming.

The scenario label applies to the entire journey, including its normal prefix. It
is not a per-point anomaly label or proof of danger. This dataset does not provide
onset annotations for evaluating alert lead time. Synthetic results cannot establish
clinical performance. The original HTTP simulator commands remain unchanged.

Run both backend and dataset tests from the repository root:

```bash
backend/.venv/bin/python -m pytest backend/tests simulator/tests -q
```

Next: implement windowed features, fit preprocessing and Isolation Forest on training
journeys only, tune thresholds on validation journeys, then evaluate once on the
held-out test journeys. Do not train or tune on the test split.

## Offline Isolation Forest baseline

Install ML dependencies separately from the serving backend, then run from the
repository root (activate your Python virtual environment first):

```bash
pip install -r ml/requirements.txt
python simulator/generate_dataset.py --output datasets/ml-baseline --seed 42
python -m ml.train --dataset datasets/ml-baseline --output ml/artifacts/baseline --seed 42
python -m pytest backend/tests simulator/tests ml/tests -q
```

The training command refuses to overwrite an existing output directory. It produces
`model.joblib` and `report.json`; generated artifacts are ignored by Git. Only load
joblib artifacts you created or trust: deserialization can execute code. Use the
recorded scikit-learn version when loading a model.

Features use trailing 12-point windows with stride 3 (configurable with
`--window-size` and `--stride`): endpoint coordinates, mean/std speed, path length,
displacement, straightness, mean heading change, stationary fraction, and mean
reported accuracy. Windows never cross journey boundaries or look ahead. Stationary
means observed speed below 0.2 m/s, not a clinical classification. Timestamp values
supply elapsed seconds only, not calendar dates. IDs and labels never enter the model.
Endpoint coordinates make this a local London baseline; it will not generalize to a
new area without retraining. Invalid coordinates, non-finite inputs, duplicate or
unordered timestamps, and journeys shorter than the window are rejected.

Isolation Forest fits only normal training windows. No scaler is used. Each journey
gets the **maximum negative `score_samples`** across its windows: a larger value means
more unusual, not a calibrated danger probability. This maximum depends on journey
length, and overlapping windows are correlated. Longer training journeys also supply
more windows. These are baseline choices, not validated production decisions.

The threshold uses only normal validation journeys: an empirical upper quantile for
`--false-alarm-target` (default 0.1). Scores must strictly exceed it to flag a journey.
This target is not a guarantee on new data; small calibration samples have coarse
resolution. Abnormal validation labels are used for reporting, not threshold fitting.
The test split is evaluated after the threshold is fixed and never tunes the model.

The report records seed, feature schema, dependency versions, source-file SHA-256
hashes, threshold, sample counts, per-journey scores, confusion counts, false-alarm
rate, recall, precision, and detection counts per scenario. Precision is null when
nothing is flagged. Metrics are **journey-level synthetic scenario detection**:
normal prefixes in anomalous journeys are not point-level labels. No point-level
accuracy or lead time is reported. Keep the test split held out from further tuning;
use a fresh evaluation dataset if development decisions use its results.

This milestone is offline only. The API, live geofence risk, and caregiver alerts do
not load or use the model. Runtime integration requires a separate evaluation and
an explicit decision about how anomaly signals should affect caregiver warnings.

### First baseline result

The checked-in `ml/reports/baseline-001.json` records the seed-42 default experiment
(60 training journeys, 30 validation, 30 test; scikit-learn 1.6.1, NumPy 2.0.2).
There were 2,148 training windows and 10 normal calibration journeys.

| Split | Normal flagged | Deviation detected | Wandering detected | Anomalous-journey recall |
|---|---|---|---|---|
| Validation | 1/10 | 3/10 | 2/10 | 25% |
| Held-out test | 0/10 | 2/10 | 5/10 | 35% |

The model missed 13 of 20 anomalous test journeys. Zero false alarms among only ten
normal journeys does not establish a reliable false-alarm rate. This baseline is
not ready to drive live alerts. The report is preserved for comparison, not a
performance claim. Next experiments should investigate route-familiarity features
and longer-duration windows using training/validation data, with a fresh final test
set once development uses these baseline test results.

## Route familiarity and longer movement context

The next offline experiment adds a normal-route reference and compares three fixed
configurations: the original short-window features, short-window features plus route
distance, and route distance plus longer movement context. Run model selection and
final evaluation as separate commands:

```bash
# Reuse the seed-42 dataset above, or generate it if it does not exist.
python -m ml.compare fit --dataset datasets/ml-baseline --output ml/artifacts/route-context --seed 42

# Fresh generator seed; only this dataset's test split will be evaluated.
python simulator/generate_dataset.py --output datasets/route-evaluation --seed 20261122 --train 3 --validation 3 --test 150
python -m ml.compare evaluate --model ml/artifacts/route-context/model.joblib --dataset datasets/route-evaluation --output ml/artifacts/route-context/evaluation.json
```

Use new output paths for subsequent experiments; outputs are never overwritten.
Only load trusted, locally generated model artifacts. Evaluation checks the feature
schema version and requires the same scikit-learn version recorded in the artifact.

**Training separation:** Every third training journey (sorted by ID) forms the route
reference. Remaining training journeys fit Isolation Forest; reference journeys do
not also provide training windows. This avoids zero nearest-neighbour distances from
matching training points to themselves. All candidates use the same fitting journeys.
The default development dataset therefore has 20 reference and 40 fitting journeys;
its baseline comparison is not the earlier model fitted on all 60 journeys.

**New features:** A Haversine BallTree measures distance to the nearest observed
reference point. Short windows add endpoint, mean, and maximum distance, plus the
fraction of points more than 30 metres from the reference. This is proximity to
sampled normal routes, not distance to a continuous road or a safe-zone boundary.
The 30-metre feature cutoff is an experimental constant, not a safety threshold.
Long-context candidates also add path length, displacement, straightness, and mean
heading change over 48 observations (235 seconds at five-second sampling). Longer
windows require more history and produce fewer scored windows; they do not establish
an earlier warning. All features are causal and each window stays within one journey.

**Selection:** Thresholds use normal validation journeys only. Highest validation
recall wins, then lowest false-alarm rate, then fewest features. Normal validation
readings calibrate the threshold and the same validation set selects the candidate,
so those validation metrics are optimistic. The fitting command never opens the test
CSV. It writes a frozen `model.joblib` containing the reference, model, threshold,
and feature configuration, plus `selection.json`. Evaluation opens only the fresh
dataset's test CSV and rejects the development generator seed. A new seed does not
create a new route distribution or prove statistical independence from the templates.

### Recorded route-context result

Checked-in reports: `ml/reports/route-context-selection-001.json` and
`ml/reports/route-context-evaluation-001.json`.

| Validation candidate | Anomalous journeys detected | Normal journeys flagged |
|---|---|---|
| Baseline, 40 fitting journeys | 3/20 | 1/10 |
| Route familiarity, short window | 20/20 | 1/10 |
| Route familiarity, long context | 20/20 | 1/10 |

The fixed tie-break selected **route_short**; the longer context did not improve
validation detection. Once frozen, the model was evaluated once on generator seed
20261122: **50/50 deviations and 50/50 wandering journeys detected, 2/50 normal
journeys flagged** (100% synthetic journey recall, 4% observed false-alarm rate).
No parameters were adjusted after inspecting these test results.

These scores measure a narrow synthetic task with shared, geographically distinct
route templates. They are not clinical validation, point-level labels, warning lead
time, or evidence of robustness to new neighbourhoods, GPS dropouts, legitimate new
routes, or real movement patterns. Familiar-route distance can flag harmless novelty.
The model remains offline and does not change live geofence risk or caregiver alerts.
A useful next evaluation would add legitimate unfamiliar trips, overlapping normal
and wandering routes, noisy GPS, and dropouts before considering live integration.

## Frozen-model stress evaluation

Test harder synthetic conditions without retraining or changing the selected model:

```bash
python simulator/generate_stress.py --output datasets/stress-evaluation --seed 20261123 --per-cohort 30
python -m ml.compare evaluate --model ml/artifacts/route-context/model.joblib --dataset datasets/stress-evaluation --output ml/artifacts/route-context/stress-evaluation.json
```

This creates only `test.csv` and `manifest.json`. The stress dataset is evaluation-only,
with six groups of 30 journeys by default. Group and scenario labels stay in the
manifest and never become model inputs. Existing directories/files are not replaced.
The evaluator adds `by_cohort` counts, false-alarm rates for normal journeys, and recall
for anomaly-labelled journeys; inapplicable rates are null.

| Group | Construction and intended label |
|---|---|
| Normal control | Ordinary synthetic familiar journey; normal |
| Legitimate unfamiliar | A smooth eastward offset up to 300 m, returning to original endpoints; time stretched to constrain observed speed; stipulated legitimate/normal |
| Noisy GPS | Normal route with added independent 20 m Gaussian coordinate noise; reported accuracy increased accordingly; normal movement |
| GPS dropout | Remove the middle third of readings, preserving timestamps and coordinates of remaining samples; normal movement |
| Familiar-route repetition | Three independently randomized circuits along familiar routes; labelled wandering for the experiment |
| Deviation control | Original route-deviation scenario; labelled deviation |

Groups sharing a base index use paired underlying normal journeys. They are correlated
comparisons, not 180 independent real-world participants. The unfamiliar path is an
illustrative warped trajectory, not a validated road route. Repeating a route can also
be intentional: its label is a synthetic test convention, not a dementia diagnosis.
Missing intervals remain unobserved; evaluating a full journey cannot establish that
an online system handles signal loss safely.

### Stress result and remaining weaknesses

The checked-in `ml/reports/stress-evaluation-001.json` uses the **identical model-file
SHA-256 and threshold** as the earlier standard evaluation. No training, feature, or
threshold adjustment was made after observing these results.

| Group | Flagged journeys | Interpretation under the stipulated labels |
|---|---|---|
| Normal control | 2/30 | Unwanted warnings |
| Legitimate unfamiliar | 30/30 | Unwanted warnings for harmless novelty |
| Noisy GPS | 30/30 | Sensor corruption mistaken for movement anomaly |
| GPS dropout | 2/30 | Does not establish detection or safe handling of outages |
| Familiar-route repetition | 7/30 | Missed 23/30 repetitive-route cases |
| Deviation control | 30/30 | Detected the original easy deviation scenario |

The overall false-alarm rate is 64/120 (53.3%) across the deliberately mixed normal
stress groups; anomaly recall is 37/60 (61.7%). These aggregates depend on the chosen
mix and are not deployment estimates. The previous 100% recall on easy shared-template
scenarios did not generalize to repetition on familiar routes. Larger maximum scores
on long repeated journeys may also reflect more opportunities to trigger a flag.

**Keep the model offline.** Route novelty, sensor quality, and inferred movement risk
need separate treatment. Next work should introduce explicit uncertain/insufficient
GPS states, prevent features spanning large signal gaps, and evaluate repetition over
longer histories. Harmless new trips require contextual knowledge; coordinates alone
cannot determine whether a trip is intentional. Any future model changes should use
new training/validation experiments and a fresh final evaluation set.

## GPS-quality-gated offline assessment

Use `ml.assess` for quality-aware replay or an explicit latest-window assessment.
The older `ml.compare evaluate` remains the **unguarded frozen baseline** for
reproducing earlier reports. Neither command is connected to live caregiver alerts.

```bash
python -m ml.assess --model ml/artifacts/route-context/model.joblib --dataset datasets/stress-evaluation --output ml/artifacts/route-context/quality-replay.json
```

This replays observation arrival times and batches only eligible feature windows.
For a current/as-of assessment of one recorded journey, specify the clock explicitly:

```bash
python -m ml.assess --model ml/artifacts/route-context/model.joblib --dataset datasets/stress-evaluation --journey normal_control_00000 --as-of 2026-06-02T00:00:00Z --output ml/artifacts/route-context/stale-example.json
```

That example intentionally assesses an old June 1 journey on June 2 and returns
`stale`. For an arrival-time assessment use the actual last timestamp from its CSV;
for a current assessment use the real current timezone-aware time. Do not substitute
an old observation time to make stale data look current.

### Quality states and recovery

Default limits are experimental configuration, not validated device specifications:

| State | Meaning |
|---|---|
| `usable` | Recent, valid data with enough consecutive reliable observations |
| `low_accuracy` | Latest reported accuracy exceeds 25 metres |
| `stale` | Latest reading is more than 30 seconds old at the supplied clock time |
| `insufficient_data` | No readings, initial warmup, or too few reliable readings since an interruption |
| `invalid_data` | Invalid coordinates/accuracy, unordered or duplicate timestamps, mixed journey/patient IDs, or a timestamp more than 5 seconds in the future |

`--max-accuracy-m`, `--max-gap-seconds`, and `--stale-after-seconds` override the
25 m, 30 s, and 30 s defaults respectively. Non-finite or invalid policies are rejected.
Bad timestamps and mixed identities are rejected rather than silently reordered.

A low-accuracy point or an interval **greater than 30 seconds** breaks the usable
segment. Feature windows cannot span that break. Scoring resumes after 12 consecutive
reliable readings for the selected short-window model (48 for the long-context model).
A later low-accuracy point resets recovery again. Low accuracy does not become a
movement anomaly. Reported accuracy can itself be wrong; high-confidence outliers
are not yet detected by this policy.

Latest-window results return `status: "unable_to_assess"`, human-readable quality
reasons, and **null `score` and `flagged`** for withheld assessments. Unknown is not
safe, low risk, or a negative anomaly prediction. For usable data, `status` becomes
`assessed` with a raw model score; the threshold was calibrated on journey maxima,
not validated for live per-reading alerts. The geofence backend and dashboard remain
unchanged and do not use these offline scores or states.

Replay restarts scoring stride within each reliable segment. It reports quality-state
counts, scored-window counts, and observation coverage, plus assessed/withheld journey
counts per cohort. A partially assessed journey is not fully observed: its maximum
score describes eligible windows only. Metrics exclude wholly withheld journeys and
use null rates when a cohort has no assessed cases. Always read coverage with metrics.
Replay checks at arrivals only and cannot report elapsed-time staleness while no data
arrives; the explicit as-of assessment handles that case. Coverage is the proportion
of received observations eligible after warmup/recovery, not coverage of elapsed time.

### Recorded quality replay

`ml/reports/quality-replay-001.json` reuses the known stress dataset as **development
evidence**, with the same frozen model hash and threshold. It is not a fresh held-out
validation of the quality policy, which was introduced after inspecting stress failures.

- All 30 noisy-GPS journeys were withheld (0% observation coverage). Their false-alarm
  rate is unknown/null, not zero; no inference was attempted on those readings.
- Dropout journeys had about 73% received-observation coverage after warmup and
  recovery; no extracted feature window crossed the missing interval.
- Normal controls retained about 91% coverage and 2/30 unwanted flags.
- Legitimate unfamiliar trips still produced 30/30 unwanted flags.
- Familiar-route repetition was still detected in only 7/30 journeys.

Tests cover stale/future clocks, invalid readings, boundary thresholds, recovery after
accuracy failures and signal gaps, model-call suppression, long-context recovery, and
coverage accounting. All backend/simulator/ML tests run with the existing command:

```bash
python -m pytest backend/tests simulator/tests ml/tests -q
```

Further work must distinguish harmless novelty from caregiver-relevant movement and
improve repeated-route detection. Quality gating alone does not solve either problem,
and it must not be presented as improved recall or clinical safety.

## Interactive map simulator

With the backend on port 8000 and frontend on port 3000, open
[the route playground](http://localhost:3000/simulator), also linked from the tracking
dashboard. No Python simulator process is needed for this view.

1. Click map locations to add waypoints, or select **Freehand draw** and drag a route.
   Every drawing starts at the fixed **H** home marker. **Undo** removes the last point;
   **New drawing** stops playback and clears the current display.
2. The faded purple route is the usual demo Home → Park → Shop → Home path. It is a
   fixed reference, not a learned model output. Toggle it with **Show faded usual route**.
3. Adjust safe-zone radius (100–600 m), reported GPS accuracy, and playback speed.
   **Try usual route** and **Try leaving zone** provide quick examples. **Fit route**
   keeps the drawing and zone in view.
4. Press **Play my walk**. The orange draft remains visible while received GPS points
   draw a solid green trail and move the marker. The response panel displays actual
   backend geofence assessments, and the alert list supports acknowledgement.
5. **Pause walk** stops after any request already in flight finishes; **Resume walk**
   continues from the next unsent point. Each replay starts a fresh synthetic patient.

The playground uses existing safe-zone, GPS ingestion, risk, and alert endpoints.
Each run creates its own `sim_...` patient ID, leaving `patient_001` unchanged. Run
history remains in SQLite; clearing the drawing does not delete stored observations
or alerts. Reloading the page clears the playground's current drawing/session view.
If the backend is unavailable, the page reports the error and lets you retry a new run.

Drawings are limited to 250 vertices and resampled into at most 300 GPS observations,
roughly 12 metres apart for short routes. Samples use current UTC timestamps and
accelerated playback; they are not physically valid walking-speed datasets. The
accuracy control changes reported uncertainty, not coordinate noise. All observations
use the existing `normal` scenario payload for compatibility; the geofence engine
uses coordinates and accuracy, never that scenario label, to assess zone membership.

This playground shows live geofence rules only. ML and offline GPS-quality assessment
are deliberately not loaded. Basemap tiles require internet access. Route sketches
are straight-line paths rather than road-matched walking directions.

Frontend sampling/geometry checks (Node.js 22.18+; run from the repository root):

```bash
node --experimental-strip-types --test frontend/tests/simulator.test.mjs
cd frontend
npm run build
```

Browser checks cover custom waypoint drawing, freehand drawing, the faded usual-route
overlay, pause/resume, zone-exit alerts, and uncertain boundary readings. To reproduce
an exit, use **Try leaving zone** with the default 300 m zone and 8 m accuracy.

## Offline next-cell prediction

The current-cell baseline counts how often each synthetic patient moves between
50 m grid cells on normal training journeys. Cell coordinates give east and north
offsets in grid units from the demo home. Each forecast ranks possible next distinct
cells by their observed transition frequencies. Forecasting requires departures
from the current cell on at least three distinct training journeys for that patient.
Repeated readings within one cell contribute no transitions. Journey boundaries,
readings with accuracy worse than 25 m, and gaps longer than 30 seconds break the
transition sequence. Single-point prediction replays a recorded observation at its
arrival time.

To fit and evaluate the current predictor, run from the route-prediction checkout with
the ML dependencies installed. Choose fresh output paths when repeating the commands.

```bash
python simulator/generate_dataset.py --output datasets/prediction-run --seed 59311 --train 60 --validation 3 --test 150
python -m ml.route_prediction fit --dataset datasets/prediction-run --model ml/artifacts/prediction-run.json
python -m ml.route_prediction predict --dataset datasets/prediction-run --model ml/artifacts/prediction-run.json --journey test_00000 --point 12
python -m ml.route_prediction evaluate --dataset datasets/prediction-run --model ml/artifacts/prediction-run.json --report ml/artifacts/prediction-results.json
```

The report in `ml/reports/markov-001.json` counts each observed change of cell once.
Coverage uses all eligible transitions as its denominator. Accuracy uses transitions
with forecasts. These synthetic journeys share London route templates. GPS jitter
near cell boundaries can create extra transitions, and opposite directions of travel
through the same cell share one prediction distribution.

### Direction-aware prediction

Newly fitted models also count next-cell transitions given the previous distinct
cell and current cell. A pair needs support from three distinct normal training
journeys for that patient. For a new segment or a rare pair, the predictor uses
the current-cell distribution when it has sufficient support. Repeated readings
in the same cell preserve the incoming direction. A signal gap or poor fix clears
it. The predict command reads observations only through the requested point.
Earlier v1 model files still support current-cell forecasts.

Evaluation reports both models on the same journeys. The recorded comparison used
60 normal training walks (seed 59311) and 150 fresh synthetic test walks (seed
59312). To reproduce it, use the newly fitted model from the commands above:

```bash
python simulator/generate_dataset.py --output datasets/direction-test --seed 59312 --train 3 --validation 3 --test 150
python -m ml.route_prediction evaluate --dataset datasets/direction-test --model ml/artifacts/prediction-run.json --report ml/artifacts/direction-comparison.json
```

The results in `ml/reports/markov-direction-001.json` include 1,624 pair-based
forecasts, 284 current-cell forecasts and 2,476 transitions with insufficient
history. Overall top-one accuracy increased from 43.5% to 54.4% at 43.5% coverage.
Top-three accuracy decreased from 87.4% to 87.0%. Coverage for wandering walks was
22.9%. The experiment measures cell transitions on shared synthetic route templates.

## Demo role selection and login

The shared `BrandLogo` component uses the team's supplied light artwork on role
selection/login, patient and caregiver screens, Story, the companion reports,
the companion response page, demo console and simulator. The logo and favicon
assets under `frontend/public/brand` embed the provided JPEG unchanged inside SVG
viewports selecting only the light artwork. This preserves the supplied lettering
and proportions; these assets contain raster artwork rather than traced vectors.

Open http://localhost:3000/ to choose **I'm receiving care** or **I'm a caregiver**.
Continue to **Log in** or **Register**, enter a demo display name, and open the
matching home. No real account is created; there is no password verification or
backend authorization. The role and display name live in sessionStorage for the
current tab. Refresh preserves the profile; Log out clears it and returns to role
selection. These profiles do not change or bind the shared synthetic patient data.

Both apps use one bottom tab bar component (`frontend/components/nav/TabBar.tsx`, state in `frontend/lib/tabs.ts`), with a tab list per role:

- Caregiver: **Home · Timeline · Story · Health · Settings** (Thai: หน้าหลัก, ไทม์ไลน์, เรื่องราว, สุขภาพ, ตั้งค่า). Home is "do I need to act?",
  Timeline is "what happened?", Story is the shared photo-and-text feed, Health is Mum's health, and Settings holds Share location, zones, places,
  outings, contacts, the language toggle and Log out.
- Patient: **Home · Story · Health · Settings**. Home is the companion, Story is the same feed, Health is My health, Settings holds the language
  switch and Log out. There is no patient Timeline.

The patient's voice conversation is a focused full-screen task, so the bar steps aside there and Back returns to Home. The bar is a sticky block
(never fixed), so it cannot cover the map sheet, an alert or a form, and it pads for the phone's bottom safe area. Tabs are at least 64 px tall.
The Home tab shows the number of act-now alerts (see the bell below).

### Caregiver Home and the bell

Home is quiet: the map, the person pill and locate control, the status chips (in zone / outside / on outing / signal may be old) and two large
actions, **Go to her** (Google Maps directions to her last fix, `directionsUrl`; off when there is no location) and **Call her** (`CallMumButton`
and the `call` screen, as before). If an act-now alert is open, a banner on the sheet names it and opens the alert screen. Conversation history,
History and Share are no longer on Home: Share is in Settings, and history is on the Timeline.
Outings is a compact card below the two primary Home actions. It shows the current outing, otherwise the next planned outing,
or an invitation to plan one when there are none. Tapping opens the existing plan list and create/edit flow. Outings is no longer
in Settings: its list and forms highlight Home, and Back returns through Outings to Home, including after refreshing a deep link.

The bell (top right), the Home banner and the Home tab badge show **act-now alerts only** (`frontend/lib/caregiver/bell.ts`): a zone exit, a heart-rate
spike, a care-companion help phrase, and the outing alerts (needs help or can't see her, a missed check-in, not arrived, overdue). A route detour or
an old GPS fix never enters the bell; it stays on the status chip. Acknowledging, pressing Found or marking an outing alert handled clears it from
the bell, and it shows on the Timeline as handled or found. The alert ladder itself is unchanged (`docs/ALERT_LADDER.md`).

### Caregiver Timeline

The Timeline tab is one day-grouped list of what happened, in her timezone (default `Asia/Bangkok`), with **All / Alerts / Chats** chips. It reads
`GET /patients/{patient_id}/timeline?filter=all|alerts|chats&tz=Asia/Bangkok&before=<iso>&limit=100` (`backend/timeline.py`). Nothing new is stored;
it is built from the existing tables:

- zone exits and entries, signal gaps, heart-rate and care-help alerts, and ladder steps (call, replies, Found), each with its open / handled /
  found state;
- outing taps and the missed check-in, not arrived and overdue moments;
- chats: companion reports she chose to share (`shared_at` set) only.

`filter=alerts` leaves chats out; `filter=chats` shows only shared chats. An unknown patient is 404. Pages run newest first; `next_before` is the
cursor for older items. Nothing more than 5 minutes past the API clock is shown (the B1 future-timestamp rule). Route detours are not on the
backend Timeline (the usual route lives in the frontend demo data).

Consent: a chat row is a one-line summary built from the report's topics (deterministic, no model call). The list never carries the transcript
or her quoted words. Tapping a chat opens the transcript only when she also shared it (`transcript_shared_at` set, the existing
`GET .../companion/reports/{report_id}/conversation`, otherwise 403); if not, the row says only the summary was shared. Open act-now rows can open
the alert screen, but the bell stays the place to act. The old walk-history map and the separate History and Conversation history screens are gone.

### Health tab: demo connection portals

The Health tab shows live heart rate first, then the sample week (steps, sleep), then one compact connect group for Garmin, Whoop and Apple Watch.
Every row is tappable in demo mode:

- `GET /patients/{patient_id}/health/portals` returns each portal's state with an honest label (`source: sample`, `demo: true`,
  "Sample data, not from a real device").
- `POST /patients/{patient_id}/health/portals/{provider}/connect` and `/disconnect` (`garmin`, `whoop`, `apple_watch`; idempotent) flip a
  per-patient flag in the `health_portals` table. They answer **404 without `SAFEZONE_DEMO=1`**, and the app then says "Available in the demo".
- Connected means the same sample week is shown under that name: "Connected · sample data, not from a real device". Nothing calls Garmin, Whoop,
  Apple or LINE, and no `GARMIN_*` value is read for this. A real Garmin personal data export (`GARMIN_EXPORT_PATH`) still shows as "From a Garmin
  personal data export". See `docs/HEALTH.md`.

The caregiver map's bottom controls can be dragged down from the grip to reveal
the map, or dragged up to restore. Clicking the grip also toggles the panel;
Arrow Up/Down and Home/End work when the grip has keyboard focus. The panel body
scrolls independently, and collapsed controls are removed from keyboard navigation.
Map padding and the locate button follow the visible panel height. The map fits
the available screen, including the demo profile and logo bars.

The receiving-care home at `/patient` opens the voice care companion and the
shared Story feed. `/caregiver`
retains the existing caregiver features and shows explicitly shared summaries on the Timeline.
The `/demo` console embeds `/caregiver?preview=1` without a login profile so the
presentation still works. This preview is not an authentication or security feature.

The original snapshot also shipped VS Code launch targets (`.vscode/`); they were left out of the
repository as editor-specific setup (the zip notes they were edited for export). Use the commands in this README instead.

## Shared Story feed (local demo)

The Story tab (Thai: **เรื่องราว**) is the shared photo-and-text journal. It was called "Check-in", then "Updates"; neither name is used for the feed any more.
The caregiver and patient Story tabs open the same
patient_001 feed: either role can post text, photos and videos, and comment on any
post. It is styled as a calm journal: large photos, short captions, day headers in her
timezone and a **Look back** / **Go to a day** picker, with no like or comment counts and no tab badge.
New posts and comments refresh every five seconds. Older posts can be loaded
with the pagination button. English/Thai switching follows the app preference.

A post may contain text (up to 4,000 characters), attachments, or both. Up to four
attachments of 25 MiB each (100 MiB in total) are accepted: JPEG, PNG, WebP, GIF, MP4, WebM and MOV.
Videos use the browser's native player; codec playback support depends on the
browser. Comments accept up to 2,000 characters. Empty posts/comments are rejected;
upload errors retain the draft. Client-generated request IDs prevent retry duplicates.

Story posts/comments are stored in the existing SQLite database. Media files are
stored under backend/checkin-media by default (ignored by Git). GPS_DB_PATH also
controls the default media parent; CHECKIN_MEDIA_PATH can override the media folder.
Restarting the API does not erase posts/media. Reset demo resets GPS/outing data,
not Story posts. Nothing is uploaded to an external storage service.

API routes (the paths, the `checkins` backend module and the `checkins` table keep their old name: renaming them touches the API, the
media folder and the tests for no user-visible gain, so only the words people read were changed):
- GET /patients/{patient_id}/checkins?limit=50&before_id=123
- POST /patients/{patient_id}/checkins (multipart: author_name, author_role, client_id,
  optional text, repeated files)
- POST /patients/{patient_id}/checkins/{post_id}/comments (JSON: author_name,
  author_role, client_id, text)
- GET /patients/{patient_id}/checkins/media/{media_id} (supports video range requests)

As with the rest of this prototype, role/name fields are demo labels, not verified
identities or access control. Both demo roles share the synthetic care circle.
Run `python -m pytest backend/tests -q` for the API regression suite, including
Story persistence, patient scoping, media validation, range reads and retries.

## Voice care companion (demo)

The patient home has one companion card, combining the invitation and voice entry.
The small settings button contains the optional check-in times. Invitations only
update while the page is open, respect quiet hours 22:00–07:00 Asia/Bangkok, and can
be delayed or dismissed. An unanswered invitation never triggers an alert.

Open the companion, start a conversation, then tap **Start voice conversation**.
Allow microphone access in the browser. The assistant reads its greeting aloud,
listens to one turn, responds aloud and listens again. **Pause conversation** turns
off listening; leaving the screen or hiding the tab also stops it. There is no
typing box. The read-only transcript can be expanded, and the English/Thai language
switch selects the recognition and speech language. If speech fails, the reply
remains visible. Failed requests retain the recognized message for an explicit retry.
Browser speech recognition/synthesis support, available voices and connectivity
vary. Try Chrome if recognition is unavailable. The browser speech service may send
audio to its own provider; the SafeZone backend receives and stores transcribed
text, not microphone recordings.

Without an API key replies are a clearly labeled **scripted demo**, with warm
responses and optional questions about daily life. These replies do not use a model.
For actual model replies, put `OPENAI_API_KEY` in the ignored `backend/.env`,
optionally set `SAFEZONE_AI_MODEL`, and restart the backend. The key stays on the
server. Each conversation requires explicit online consent; only that conversation
text is sent to OpenAI, with `store: false`. Failed online requests report an error
instead of silently switching engines. The online adapter is covered by a mocked
test; a real provider request requires local credentials.

Finishing a conversation creates a persistent, private summary from the person's
own transcribed replies. Topic matching links exact quotes and repeated mentions,
retains unmatched words, and identifies unmentioned topics as unknown. This is not
a diagnosis, medical risk score or clinical assessment. The person reviews the
summary and explicitly confirms sharing before it appears on the caregiver Timeline.
Caregivers see each shared conversation as a Timeline chat row: a one-line summary
from its topics, under her local day (Asia/Bangkok). Tapping the row shows the full
conversation, grouped by speaker, only when she shared it; otherwise it says only the
summary was shared. The daily overview API (`GET .../companion/reports/overview`)
still selects up to three representative patient replies, retains attribution/negative
wording, suggests a gentle follow-up, and keeps unmentioned topics unknown. This is a
deterministic evidence summary, not a model-generated clinical interpretation. The
caregiver app no longer has a separate Conversation history screen.

New sharing confirmation explicitly includes the summary and the full patient/AI
transcript. A separate persisted transcript-sharing timestamp gates the caregiver
conversation endpoint. Existing summary-only shares stay summary-only after upgrade;
the patient can separately confirm sharing the full conversation from their summary.
Patients can preview the complete transcript before sharing. Caregivers can mark
a shared chat as read on the Timeline. No call or external
notification is sent. As elsewhere, this demo uses a shared synthetic patient and
has no authenticated access control; private/share states demonstrate the workflow.

### Live Thai / English voice API

The companion also supports direct speech-to-speech through OpenAI Realtime over
WebRTC. Unlike the scripted demo, this uses microphone media and streamed model
audio, without browser SpeechRecognition or operating-system TTS. Thai is selected
by the app's Thai language switch. The model uses a gentle care-companion prompt,
semantic turn detection with low eagerness, and allows interruption.

1. Create your own OpenAI project API key. If a key has been posted in a chat or
   elsewhere, revoke it and create a new one. Never paste a key into the frontend.
2. Fill the ignored `backend/.env` locally (a blank template is prepared):

   ```dotenv
   OPENAI_API_KEY=your_new_key_here
   SAFEZONE_SUMMARY_MODEL=gpt-4.1-mini
   SAFEZONE_REALTIME_MODEL=gpt-realtime-2.1-mini
   SAFEZONE_REALTIME_VOICE=marin
   SAFEZONE_TRANSCRIBE_MODEL=gpt-live-transcribe
   ```

3. Restart the backend. Open the companion and choose **Start another conversation**
   if an earlier scripted conversation is restored. Enable **Use live AI voice**,
   review the audio-sharing and paid-API consent, and start the conversation.
4. Tap **Start talking**, allow microphone access, and speak Thai. **End voice call**
   closes the peer connection, stops microphone tracks and requests a server-side
   hangup. A hidden tab or leaving the screen also stops the call. Each browser call
   ends after ten minutes; this client limit is not an account billing limit.

The server exchanges an SDP offer at `/v1/realtime/calls`; it never returns the
project key to the browser. Paid call creation accepts only this demo's localhost
frontend origins and is rate limited. API key/quota/configuration failures are
shown as errors, without provider response bodies or a silent scripted fallback.
A configured key is not necessarily valid or funded: a real call must confirm that.

Final audio transcripts are saved with idempotent item IDs and conversation order,
including when ASR arrives after the assistant's answer. Failed saves stop the call
and retain a retry queue in this tab's sessionStorage. Reports wait for saved
transcripts and a stopped connection. Transcription failures/incomplete turns are
shown; missing speech is not invented. Transcripts may contain recognition errors,
and reports retain their existing explicit review/share workflow. SafeZone does not
save microphone recordings; audio is transmitted to OpenAI during the call.

Opted-in online conversations also request a structured AI summary when the person
finishes. It contains an overall description, self-reported observations, optional
follow-up suggestions and relevant unknowns, with English and Thai versions stored
together. Every observation cites the person's message IDs; assistant text is not
self-report evidence. Only this conversation is sent to the Responses API, with
`store: false`. No location data, contact list or other conversations are included.
The summary is private until explicitly shared; the caregiver can then open it in
the Timeline. A provider failure is labelled, preserves the exact replies and can
be retried before sharing. A shared report is never silently regenerated.

The language switch uses one shared reactive store across mounted views and tabs.
Known demo outing titles, names and distance units are localized as well as the
interface. Family-entered text and conversation transcripts retain their original
wording. AI summaries switch between their stored English and Thai versions
without an additional paid request.

Reference: [WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc?api=realtime),
[Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations),
[model](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini).
The adapter and transport lifecycle have mocked regression coverage. Live Thai
voice quality, microphone playback and paid provider access require a valid key and
manual microphone testing. This remains a local demonstration with synthetic data.

Regression checks from the repository root:

```bash
python -m pytest backend/tests -q
node --experimental-strip-types --test frontend/tests/*.test.mjs
```
