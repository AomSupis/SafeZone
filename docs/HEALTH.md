# Health tab

The caregiver app shows a Health screen (HR, steps, sleep) next to Mum's map. Cards are
shared, props-driven components so a future **patient** app can mount the same UI.

## No patient app yet

Checked 28 Nov 2026 (London):

- `git ls-remote https://github.com/AomSupis/SafeZone`: only `main` (`b729dd7`) and
  `steven/api-integration` (`157c925`). No patient or mobile branch.
- `git branch -r` on this clone: `origin/main`, `origin/steven/api-integration`.
- GitHub API: `AomSupis/SafeZone` is private, **forks_count = 0**. `gh repo list AomSupis`
  has SafeZone and RCGP-Experiment only. A wider `gh search repos "safezone"` did not
  turn up a patient app for this project.
- In the tree, `frontend/lib/caregiver/patient.ts` is demo place data for the caregiver
  app, not a patient-facing UI. Routes are `/`, `/demo`, `/simulator`, `/checkin/[token]`.

Until a patient app exists, the caregiver screen is the host.

## Mounting the cards (caregiver today, patient later)

`frontend/components/health/HealthCards.tsx` takes **data and callbacks in**. It does not
call `useApp`, the API, or anything caregiver-only. The host owns navigation and fetching.

Caregiver host: `frontend/components/caregiver/Health.tsx` (Back bar, `useSafeZone` clock,
`GET /patients/{id}/health/sample` and `/health/live`).

A patient app would:

1. Include the existing design tokens (`frontend/app/caregiver.css`, or the same `--brand`
   / `--muted` / `.cg-card` / `.cg-btn` classes).
2. Fetch the same two endpoints (or a patient-scoped equivalent).
3. Render something like:

```tsx
import HealthCards from '../components/health/HealthCards';

<HealthCards
  lang={lang}
  intro="Your week, from the watch you connected."
  sample={sample}
  live={live}
  ticks={ticks}
  failed={failed}
  liveDown={liveDown}
  stale={stale}
  signalLine={signalLine}
  garmin={sample?.provider?.garmin}
  onConnectGarmin={onConnectGarmin}
/>
```

No screen restructure is required: keep the host's chrome (back bar, tabs) and pass props.

## Providers

`SAFEZONE_HEALTH_PROVIDER=sample|garmin` (default `sample`). Implemented in
`backend/health_providers.py`.

- **SampleProvider** — deterministic demo week (`health_sample.py`). Label is always
  "Sample data, not from a real device".
- **GarminProvider** — official seams only (no unofficial Connect scraping, no paid
  libraries). It reads `GARMIN_API_KEY` from the environment and never logs it.
  - OAuth / Health API: `GARMIN_CLIENT_ID`, `GARMIN_CLIENT_SECRET`, `GARMIN_ACCESS_TOKEN`.
    Official origin: `https://apis.garmin.com/wellness-api/rest/`. Secrets go in headers,
    never in the URL. A lone API key cannot read a user's heart rate. Garmin's Health API
    needs program approval, a client id and secret, and a **user** OAuth access token.
  - Personal data export: `GARMIN_EXPORT_PATH` pointing at a JSON file with a `days`
    array (`date`, `steps`, `resting_hr`, `sleep_h`, `hrv_ms`). This is what makes the
    provider **live** today. The label then becomes "From a Garmin personal data export".
    An export is one person's data, so it only applies to `GARMIN_EXPORT_PATIENT_ID`
    (default `patient_001`); every other patient keeps sample data. A missing or
    implausible `resting_hr` (outside 25-200 bpm) uses the default resting rate of 70.

If Garmin is requested but the export is missing or invalid, the sample provider is used
and the sample label is kept. The Connect Garmin button shows **Not configured** unless
the provider is live (then it shows **Connected**). Whoop and Apple Watch stay Roadmap.
