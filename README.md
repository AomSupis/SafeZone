# SafeZone — GPS Tracking and Geofencing Foundation

**Demo only.** Uses synthetic GPS coordinates. Not a medical device, emergency system, or secure patient-tracking product. No authentication is provided in this prototype. Do not insert real personal/location data.

## What works
- Python simulator creates `normal`, `deviation`, and `wandering` GPS traces around central London.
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
  -d '{"zones":[{"name":"Familiar neighbourhood","latitude":51.5074,"longitude":-0.1278,"radius_m":300}]}'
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
