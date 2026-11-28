# Voice check-in: API seam (not implemented)

**Owner: Lucas.** This branch only fixes the request shape so the frontend and the voice bot can be built
against the same contract. Nothing is stored and no AI or speech service is called.

## Route

`POST /patients/{patient_id}/checkins/voice` (`backend/voice_checkin_contract.py`)

Today: validates the body (422 if it is wrong) and then answers **501** with
`"Voice check-in is not built yet (owned by Lucas). This is the agreed request shape."`

### Request body (`VoiceCheckinSummaryIn`; TS: `VoiceCheckinSummaryIn` in `frontend/lib/api.ts`)

| Field | Type | Rules |
|---|---|---|
| `recorded_at` | ISO datetime | must include a timezone |
| `duration_s` | number | 1–120 |
| `language` | `"th"` \| `"en"` | |
| `transcript` | string | 1–4000 chars |
| `summary` | string | 1–1000 chars (AI or manual summary) |
| `mood` | `"good"` \| `"ok"` \| `"low"` \| `"unknown"` | default `"unknown"` |
| `movement_note` | string \| null | ≤ 500 chars, e.g. a line about today's GPS movement |
| `source` | `"ai"` \| `"manual"` | default `"ai"` |

### Planned response (201, once built)

`{"id", "patient_id", "recorded_at", "summary", "mood", "stored": true}` (TS: `VoiceCheckinStored`).

## How to take it over

Replace the body of `voice_checkin()` in `backend/voice_checkin_contract.py` (or swap the router that
`main.py` includes with one line). Keep the request model, or change it here and in `frontend/lib/api.ts`
together. The existing tests in `backend/tests/test_health_voice.py` assert the 501; update them when it is built.
