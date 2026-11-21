<<<<<<< HEAD
# Dementia Safety — GPS Tracking MVP

**Demo only.** Uses synthetic GPS coordinates. Not a medical device, emergency system, or secure patient-tracking product. No authentication is provided in this prototype. Do not insert real personal/location data.

## What works
- Python simulator creates `normal`, `deviation`, and `wandering` GPS traces around central London.
- FastAPI validates, receives, and stores GPS points in SQLite.
- Next.js + MapLibre dashboard polls the API every 2 seconds, draws a historical route, and moves the patient marker.
- The latest GPS timestamp and scenario are shown; a stale GPS reading is flagged.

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
pip install -r requirements.txt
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
1. Add geofence alerts and acknowledgement.
2. Engineer route features from GPS history.
3. Train Isolation Forest on normal simulated trajectories.
4. Train a Markov route-transition predictor.
5. Validate on unseen simulated trips and later representative consented real-world data.
6. Before deploying to real users: add authentication, role-based authorization, secure transport/storage, data retention and audit controls, and clinical/regulatory review.

## Why SQLite for now?
SQLite needs no extra service. When building geographical queries and real-world scale, switch to PostgreSQL + PostGIS and an indexed spatial column. Keep the REST API contract unchanged.
=======
# SafeZone
>>>>>>> e6ce3ede8ae6343a561abd81151ae1ecee7e1a46
