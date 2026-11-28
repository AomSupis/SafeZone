# Health tab

Both apps have a Health tab: the caregiver's Health (Mum's health, next to her map) and the patient's
**My health**. They render the same shared, props-driven cards. The order is live heart rate first,
then the sample week (steps, sleep) under one heading, then one compact connect group.

## Two hosts, one set of cards

`frontend/components/health/HealthCards.tsx` takes **data and callbacks in**. It does not
call `useApp`, the API, or anything caregiver-only. The host owns navigation and fetching.

- Caregiver host: `frontend/components/caregiver/Health.tsx` (clock and language from `useApp`).
- Patient host: `frontend/components/entry/PatientHealth.tsx` (demo clock via `useDemoNow`, patient copy).

Both fetch with the same hooks: `useHealth` (`GET /patients/{id}/health/sample` and `/health/live`) and
`useHealthPortals` (`GET /patients/{id}/health/portals`, and the connect / disconnect toggle). Each renders
something like:

```tsx
import HealthCards from '../health/HealthCards';

<HealthCards
  lang={lang}
  copy={h}
  intro={healthIntro(h, lang, portals, 'patient')}
  sample={sample}
  live={live}
  ticks={ticks}
  failed={failed}
  liveDown={liveDown}
  stale={stale}
  signalLine={signalLine}
  portals={portals}
  onTogglePortal={toggle}
  portalBusy={busy}
  portalNote={note}
/>
```

No screen restructure is required: keep the host's chrome (tabs) and pass props.

## Connection portals (demo)

Garmin, Whoop and Apple Watch each have a row with a Connect / Disconnect button
(`backend/health_portals.py`, state in the `health_portals` table, default not connected).
This is a demo switch over sample data, not a vendor link.

- `GET /patients/{id}/health/portals`: each portal's `state`, `source` (`sample`, or `export`
  for a real Garmin export), `demo`, `switchable` and `label`. The top level also says
  `source: sample`, `demo: true` and whether writes are allowed (`writable`).
- `POST /patients/{id}/health/portals/{provider}/connect` and `/disconnect`, provider
  `garmin`, `whoop` or `apple_watch`. Idempotent. **404 without `SAFEZONE_DEMO=1`**, and
  404 for an unknown provider. In the app, a 404 shows "Available in the demo. Nothing was changed."
- Connecting shows the same sample week under that name. Nothing calls Garmin, Whoop, Apple
  or LINE, and nothing reads `GARMIN_*` secrets for this.

Labels stay honest (EN and TH in `frontend/lib/health.ts`):

- Connected: "Connected · sample data, not from a real device".
- Not connected: "Not connected".
- A real Garmin export: "Connected · from a Garmin personal data export". That row has no
  button (`switchable: false`); the demo switch does not change it.

Whoop and Apple Watch never say "live" or "official". There is no LINE row on the Health tab.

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
and the sample label is kept, and the Garmin row is the demo switch like the others. The
export path is unchanged by the portals.
