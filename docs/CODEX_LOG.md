# AI coding log: "How Codex helped" slide

Rules for this file: every row below comes from `git log` on `main @ bdf7958` (27 Nov 2026) or from this
branch's own commits. Nothing is inferred from memory. Anything git cannot show is marked **to fill by team**.
Times are commit times in UTC (London is UTC+0 this week).

How to re-check: `git log bdf7958 --format='%h %ad %an %s%n%(trailers:key=Co-Authored-By,valueonly)' --date=iso-strict`

## 1. What git actually records

| Signal in git | Count on `main @ bdf7958` |
|---|---|
| Commits | 22 (1 by `Supisara Kangval`, 21 by `AomSupis`) |
| Commits with a `Co-Authored-By: Claude Opus 5.5` trailer | 1 (`a5223e7`) |
| Commits with a `Co-Authored-By: Claude Sonnet 5.5` trailer | 7 (`3b42c40` … `bdf7958`), all with the same `Claude-Session` link |
| Commits that name **Codex** | 1: the merge `bdf7958` "Merge **codex/**route-prediction into main" (a branch name only; that merge commit itself carries a Claude Sonnet trailer) |
| Commits with no AI trailer | 14 (`e6ce3ed` … `9069668`, `73c3c17`, `b655d8f`). Git does not say whether a tool helped: **to fill by team** |

Honest summary for the slide: git shows Claude Code co-authorship on the caregiver app, outings, demo console
and Kanchanaburi rebuild. The only Codex mark in git is the `codex/route-prediction` branch name. If Codex
wrote the route-prediction work (or the earlier ML/simulator commits), the team has to confirm it (**to fill by team**).

## 2. Commit log (main @ bdf7958)

| Commit | Date (UTC) | Author | What changed (commit subject) | Size | AI trailer in git | Tool / prompt / time saved |
|---|---|---|---|---|---|---|
| `e6ce3ed` | 21 Nov 23:50 | Supisara Kangval | Initial commit | 1 file, +1 | none | to fill by team |
| `d19b1f7` | 21 Nov 23:55 | AomSupis | Initial commit: SafeZOne project | 13 files, +1607 | none | to fill by team |
| `c9ba3aa` | 21 Nov 23:57 | AomSupis | Merge GitHub README with SafeZOne project | 1 file, +4 | none | to fill by team |
| `5867979` | 22 Nov 00:19 | AomSupis | Add geofencing and basic risk assessment foundation | 8 files, +442 −21 | none | to fill by team |
| `4e90719` | 22 Nov 00:23 | AomSupis | Add persistent caregiver alerts and acknowledgement | 6 files, +216 −4 | none | to fill by team |
| `c8bb0b6` | 22 Nov 00:30 | AomSupis | Add reproducible journey datasets for ML experiments | 4 files, +235 | none | to fill by team |
| `73f4e21` | 22 Nov 00:37 | AomSupis | Add offline trajectory features and Isolation Forest baseline | 8 files, +845 | none | to fill by team |
| `c25576b` | 22 Nov 00:42 | AomSupis | Add route familiarity features and frozen model evaluation | 7 files, +2006 −4 | none | to fill by team |
| `532ebfe` | 22 Nov 00:50 | AomSupis | Add frozen-model stress evaluation for GPS and route novelty | 6 files, +1430 −1 | none | to fill by team |
| `7cf4969` | 22 Nov 00:59 | AomSupis | Add offline GPS quality gating and gap-safe assessment | 5 files, +3792 | none | to fill by team |
| `4c9290a` | 22 Nov 01:08 | AomSupis | Add interactive route drawing and geofence playback simulator | 7 files, +306 −1 | none | to fill by team |
| `9069668` | 22 Nov 01:17 | AomSupis | Show sustained route deviations during simulator playback | 4 files, +127 −8 | none | to fill by team |
| `73c3c17` | 22 Nov 01:20 | AomSupis | Learn and evaluate patient-specific next-cell transitions offline | 4 files, +254 | none (branch later merged as `codex/route-prediction`) | to fill by team |
| `b655d8f` | 22 Nov 20:56 | AomSupis | Use incoming direction for supported next-cell forecasts | 4 files, +220 −28 | none (tip of `codex/route-prediction`) | to fill by team |
| `a5223e7` | 25 Nov 01:12 | AomSupis | Add family caregiver app UI with editable safe zones, places and contacts | 24 files, +2338 −14 | Claude Opus 5.5 | to fill by team |
| `3b42c40` | 25 Nov 02:40 | AomSupis | Add planned outings with travel pause and companion check-ins | 19 files, +1561 −20 | Claude Sonnet 5.5 | to fill by team |
| `4281e72` | 26 Nov 00:46 | AomSupis | Add demo console with map control, demo clock and scenarios | 18 files, +1113 −17 | Claude Sonnet 5.5 | to fill by team |
| `0b55725` | 26 Nov 00:59 | AomSupis | Fix demo map collapsing under the global main{} style | 2 files, +4 −4 | Claude Sonnet 5.5 | to fill by team |
| `c673336` | 26 Nov 01:07 | AomSupis | Show signal lost sooner in demo mode | 5 files, +11 −10 | Claude Sonnet 5.5 | to fill by team |
| `3ab0d78` | 27 Nov 16:55 | AomSupis | Rebuild the demo around Nok, Nam and ยายสาย in Kanchanaburi | 19 files, +313 −107 | Claude Sonnet 5.5 | to fill by team |
| `050a27b` | 27 Nov 16:59 | AomSupis | Centre caregiver maps on Kanchanaburi instead of London | 3 files, +6 −3 | Claude Sonnet 5.5 | to fill by team |
| `bdf7958` | 27 Nov 17:14 | AomSupis | Merge codex/route-prediction into main | merge (+446 from the branch) | Claude Sonnet 5.5 | to fill by team |

All `Claude-Session` trailers (8 commits, `a5223e7` … `bdf7958`) point to the same session:
`https://claude.ai/code/session_01AtGgWp8LGkNEEmDhaMFyHU`.

## 3. Branch `steven/api-integration` (local, not pushed)

| Commit | What | Source (from the commit body) |
|---|---|---|
| `e5323a5` | CORS origins from `SAFEZONE_CORS_ORIGINS` (never `*`); contacts 404 unless `SAFEZONE_DEMO=1`; `/health` reports `demo` | **Codex** (codex-cli 0.163.0, workspace-write sandbox), standing in for Claude Code Opus, which was logged out. Reviewed and test-run by hand; one test-fixture fix done by hand. |
| `f2f30e4` | One shared frontend API client (`frontend/lib/api.ts`) | written directly, no Codex |
| `0360968` | Deploy config and env docs | written directly, no Codex |
| `c7f6d85` | `scripts/prestage-check.sh` | written directly, no Codex |
| `b74bbbb` | This Codex log template | written directly, no Codex |
| `f0f024e` | B1 future-timestamp guard (Lucas's item, done here for the ladder) | **Codex** stand-in; test-day shift and guard tests by hand |
| `6e4be8d` | Alert ladder state machine, notifier seam, recipients, deliveries, health sample, voice seam | **Codex** stand-in (two briefs); `service.py` rewrite for strict typing/lint and extra transition/idempotency tests by hand |
| `a7d2355` | Ladder panel + Found button in the caregiver app | written directly, no Codex |
| `cf82efb` | Pre-stage check walks the ladder | written directly, no Codex |
| `506a0ff` | Ladder / voice seam docs | written directly, no Codex |

## 3b. Branch `steven/health-tab-ui` (local, not pushed)

| Commit | What | Source (from the commit body) |
|---|---|---|
| `20ea462` | `backend/health_live.py`: live sample heart rate on the demo clock, plus its tests | **Codex** (codex-cli via `app-factory/scripts/codex-worker.sh`, workspace-write sandbox, staged copy), standing in for Claude Code Opus, which was logged out. Interface and acceptance list frozen by hand; test imports fixed by hand; reviewed and test-run by hand. |
| `c5cf124` | `GET /patients/{id}/health/live` | written directly, no Codex |
| `592fab5` | Health tab copy (EN/TH) and pure helpers | written directly, no Codex |
| `a89af1e` | Health screen in the caregiver app | written directly, no Codex |

## 4. Codex outside git (verifiable from review files, not from git)

- 27 Nov ~17:30 London: `codex review --base c9ba3aa` (codex-cli 0.163.0, read-only sandbox) on `main @ bdf7958`
  found 2 × P1 about late/out-of-order GPS readings and outings. The reviewer accepted both as valid and
  downgraded them to notes (`review.md`, "Notes" and "Rejected findings"). Raw output was saved by the reviewer, not in the repo.

## 5. Slide inputs still needed (to fill by team)

- Which commits Codex actually wrote or helped with (especially `codex/route-prediction`, and the ML/simulator commits with no trailer): **to fill by team**
- Prompts or tasks given to Codex, with one before/after example: **to fill by team**
- Time saved or bugs caught, with a number you can stand behind: **to fill by team**
- Where Codex was wrong and a human fixed it: **to fill by team**
- Screenshot or terminal capture for the slide: **to fill by team**
