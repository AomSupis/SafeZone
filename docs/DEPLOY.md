# Deploying SafeZone (hackathon demo)

SafeZone has two parts: a Next.js frontend (`frontend/`) and a FastAPI + SQLite backend (`backend/`).
The data is synthetic and the API has **no authentication**. Treat any public API URL as readable and
writable by anyone who finds it.

## Environment variables

### Backend (`backend/.env.example`)

| Variable | Default | What it does |
|---|---|---|
| `GPS_DB_PATH` | `backend/gps.db` | SQLite file. Use a fresh path per stage run. |
| `SAFEZONE_CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma list of browser origins allowed to call the API. `*` is refused at startup. Add the Vercel URL here when the frontend is hosted. |
| `SAFEZONE_DEMO` | off | `1` turns on demo mode: `POST /demo/clock`, `POST /demo/reset`, `GET/PUT /patients/{id}/contacts` and `GET/PUT /patients/{id}/recipients`. Off, those answer 404. |
| `SAFEZONE_PUBLIC_URL` | `http://localhost:3000` | Base of the companion check-in links sent on LINE. |
| `LINE_CHANNEL_ACCESS_TOKEN` | unset | Optional, used only by the existing outing check-in prompts (`line_notify.py`). Without it no LINE message is sent. Never commit it. |
| `SAFEZONE_CALL_AFTER_S` | `300` | Alert ladder: seconds (on the API clock, so sped up in demo mode) without a reply before the mock phone-call step. |
| `SAFEZONE_HR_MARGIN_BPM` | `40` | Sample HR threshold = clamp(resting + margin, floor, ceiling). |
| `SAFEZONE_HR_THRESHOLD_FLOOR_BPM` | `100` | Lower bound of the sample HR threshold. |
| `SAFEZONE_HR_THRESHOLD_CEILING_BPM` | `150` | Upper bound of the sample HR threshold. |
| `SAFEZONE_HR_DEBOUNCE_S` | `30` | Seconds on the API clock a sample spike must last before it opens or attaches a ladder incident. |
| `SAFEZONE_HR_COOLDOWN_S` | `600` | Seconds on the API clock before a new HR incident can open after the last one. |
| `SAFEZONE_HELP_COOLDOWN_S` | `600` | Seconds on the API clock before a care-companion help phrase can raise another alert (see `docs/ALERT_LADDER.md`). |
| `SAFEZONE_HEALTH_PROVIDER` | `sample` | `sample` or `garmin`. Falls back to sample if Garmin credentials are missing or invalid. |
| `GARMIN_API_KEY` | unset | Read by `GarminProvider`. Not sufficient on its own to read heart-rate data. Never commit the value. |
| `GARMIN_CLIENT_ID` / `GARMIN_CLIENT_SECRET` / `GARMIN_ACCESS_TOKEN` | unset | Official Garmin Health API OAuth (program client + user access token). |
| `GARMIN_EXPORT_PATH` | unset | Path to a Garmin personal-data export JSON file. This is what makes the Garmin provider live today. |
| `GARMIN_EXPORT_PATIENT_ID` | `patient_001` | The one patient the export belongs to. Every other patient keeps sample data (an export is one person's data). |
| `SAFEZONE_LINE_NOTIFIER` | `mock` | Alert ladder LINE step: `mock` records "mock, nothing was sent". `module.path:factory` loads a real adapter (Sara's LINE client). See `docs/ALERT_LADDER.md`. |
| `SAFEZONE_CALL_NOTIFIER` | `mock` | Alert ladder phone step. Keep `mock`: nothing is dialled. |
| `OPENAI_API_KEY` | unset | Care companion (Lucas). Optional: without it the companion stays in the labelled scripted mode. With it, online replies and realtime voice are possible **and paid**, and these routes are open whether or not `SAFEZONE_DEMO` is set (no auth). `companion.py` also loads `backend/.env` via python-dotenv without overriding exported values. Never commit it. |
| `SAFEZONE_AI_MODEL` / `SAFEZONE_REALTIME_MODEL` / `SAFEZONE_REALTIME_VOICE` / `SAFEZONE_TRANSCRIBE_MODEL` | see `backend/.env.example` | Companion model and voice names. The realtime connect route only accepts browser origins in `SAFEZONE_CORS_ORIGINS`. |
| `CHECKIN_MEDIA_PATH` | `checkin-media/` next to `GPS_DB_PATH` | Where Story photos and videos are stored (the `checkins` routes). `/demo/reset` does not delete Story posts or media. |

### Frontend (`frontend/.env.example`)

| Variable | Default | What it does |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000` | Backend base URL, no trailing slash. Baked in at build time, so redeploy after changing it. (`NEXT_PUBLIC_API_URL` is still read as a fallback.) |
| `NEXT_PUBLIC_PATIENT_TZ` | `Asia/Bangkok` | Timezone outings are shown in. |

## Run locally (recommended for the stage demo)

```bash
# Backend, bound to this machine only
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -r requirements-dev.txt
GPS_DB_PATH=/tmp/safezone-stage.db SAFEZONE_DEMO=1 uvicorn main:app --host 127.0.0.1 --port 8000

# Frontend
cd frontend && cp .env.example .env.local && npm ci && npm run build && npm run start   # http://localhost:3000
```

### Stage demo order: zone LINE, then heart-rate LINE, then the call

Defaults are already set for it (`SAFEZONE_CALL_AFTER_S=300`, `SAFEZONE_HR_DEBOUNCE_S=30`). In the `/demo` console: **Reset demo**, press **5x** (or 20x for a quick
run), then press **Chukdon Market** (Mum is placed outside her zone). Watch "What the system did" and the caregiver Alerts screen: the zone-exit LINE
step appears at once, the heart-rate LINE step about 33 s later at 5x (9 s at 20x), and the mock call about 60 s after the start at 5x (15 s at 20x).
Everything is mock: nothing is sent or dialled. Details and the measured table are in `docs/ALERT_LADDER.md`.

`SAFEZONE_DEMO=1` is fine here because the API is only reachable from this laptop.

Keep it to **one uvicorn worker** (no `--workers`): the DB lock and the alert sender thread are per
process, so more workers would send the same LINE/call delivery more than once.

## Frontend on Vercel (config only, nothing is deployed by this branch)

1. Vercel → New Project → import the repo → **Root Directory: `frontend`**. `frontend/vercel.json` pins the Next.js framework, `npm ci` and `npm run build`.
2. Project → Settings → Environment Variables: set `NEXT_PUBLIC_API_BASE_URL` (and optionally `NEXT_PUBLIC_PATIENT_TZ`).
3. Add the Vercel URL (e.g. `https://safezone-xyz.vercel.app`) to the backend's `SAFEZONE_CORS_ORIGINS`.

The Vercel page is HTTPS, so it can only call an HTTPS API (or `http://localhost:8000` on the presenter's own
laptop in Chrome). The plain options are:

- **Same laptop:** set `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000` and run the backend locally. Only that laptop sees data.
- **Backend behind a URL:** run uvicorn on `127.0.0.1` and put an HTTPS tunnel or reverse proxy in front
  (for example a free Cloudflare quick tunnel: `cloudflared tunnel --url http://127.0.0.1:8000`). Set
  `NEXT_PUBLIC_API_BASE_URL` to the tunnel URL.

## Rules for a backend on a public URL

- Keep `SAFEZONE_DEMO` **unset**. Then `/demo/reset`, `POST /demo/clock`, contacts, recipients and the Health portal connect / disconnect answer 404.
- Without demo mode the console at `/demo` cannot speed time or reset, and the Contacts screen says contacts are off.
  If the stage run needs them, run the API locally instead of opening demo mode to the internet.
- Never set `SAFEZONE_CORS_ORIGINS` to `*` (the API refuses to start).
- Still exposed without auth, even with demo mode off: GPS history and location, safe zones, places (home
  coordinates), alerts, and `/patients/{id}/outings`, which returns each outing's `companion_token` (the only
  credential for `/checkin/{token}`), the alert-ladder routes (anyone can read incidents, reply or press Found), and
  `/patients/{id}/timeline` (places, alerts and shared chat summaries; never transcripts). That is acceptable only with synthetic data. Shut the tunnel down after the demo.
- Use a fresh `GPS_DB_PATH` and never load real people's data.

### Risk note: paid OpenAI and open uploads (decision: left open)

The care-companion routes (`/patients/{id}/companion/...`) and the Story routes (`/patients/{id}/checkins`, photo and video upload) have **no
authentication and no gating**, with or without `SAFEZONE_DEMO`. Junyi chose to leave them open for the demo. On a public URL that means:

- If `OPENAI_API_KEY` is set on that backend, **anyone who finds the URL can spend your OpenAI money** (online replies, realtime voice sessions). Only
  per-conversation limits exist; there is no per-caller limit. Do not put a real key on a public backend. Without a key the companion is scripted and free.
- Anyone can upload photos and videos to the host's disk (size and type are checked, nothing else), read the feed, and send help phrases that raise a
  care-help alert on the ladder. Use synthetic data and shut the tunnel down after the demo.
- Before this goes anywhere real: put the companion and check-in routes behind the caregiver or patient session, rate-limit them, and set a spend cap on the OpenAI key.

## Pre-stage check

`scripts/prestage-check.sh` starts both apps on a fresh temporary database, waits for health, runs the
`wandering` scenario, walks the alert ladder (incident → mock LINE → demo clock past the timeout → mock call →
Found twice), then shuts everything down. See the script header for options.
