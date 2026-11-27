#!/usr/bin/env bash
# Pre-stage check: one command before going on stage.
#   1. starts the API on a fresh temporary GPS_DB_PATH (127.0.0.1 only, demo mode OFF)
#   2. builds and starts the frontend pointed at that API
#   3. waits for both to be healthy
#   4. checks CORS and that demo-only endpoints stay closed
#   5. runs the simulator's `wandering` scenario and checks the stored result
#   6. walks the alert ladder: wander -> incident -> mock LINE step -> (API restarted with SAFEZONE_DEMO=1)
#      demo clock advanced past the call timeout -> mock phone-call step -> Found (twice) closes it for everyone
#   7. shuts everything down and deletes the temp folder; exits non-zero on any failure
#
# Usage (from anywhere):   scripts/prestage-check.sh
# Options (env vars):
#   API_PORT=18000 WEB_PORT=13000   ports to use (defaults avoid the usual 8000/3000)
#   PYTHON=...                      python with backend deps (default: .venv/bin/python, backend/.venv/bin/python, python3)
#   SKIP_BUILD=1                    reuse frontend/.next instead of rebuilding (it must have been built for the same API URL)
#   KEEP_TMP=1                      keep the temp folder (DB and logs) for inspection
# Note: the simulator's traces are the old London coordinates. This is a backend + wiring smoke test,
# not the stage visual (the caregiver map is centred on Kanchanaburi).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_PORT="${API_PORT:-18000}"
WEB_PORT="${WEB_PORT:-13000}"
API="http://127.0.0.1:${API_PORT}"
WEB="http://127.0.0.1:${WEB_PORT}"
PATIENT="prestage_check"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/safezone-prestage.XXXXXX")"
export GPS_DB_PATH="$TMP/stage.db"
API_PID=""; WEB_PID=""; FAILED=0

if [[ -z "${PYTHON:-}" ]]; then
  for candidate in "$ROOT/.venv/bin/python" "$ROOT/backend/.venv/bin/python" "$(command -v python3 || true)"; do
    if [[ -n "$candidate" && -x "$candidate" ]]; then PYTHON="$candidate"; break; fi
  done
fi

say()  { printf '\n== %s\n' "$*"; }
ok()   { printf '  ok   %s\n' "$*"; }
fail() { printf '  FAIL %s\n' "$*" >&2; FAILED=1; }

stop() {
  local pid="$1"
  [[ -z "$pid" ]] && return 0
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || return 0; sleep 0.25; done
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
}

cleanup() {
  local code=$?
  say "Tearing down"
  stop "$WEB_PID"; stop "$API_PID"
  if [[ $code -ne 0 || $FAILED -ne 0 ]]; then
    for log in api web simulator; do
      [[ -f "$TMP/$log.log" ]] && { echo "--- last lines of $log.log"; tail -n 25 "$TMP/$log.log"; }
    done
  fi
  if [[ "${KEEP_TMP:-}" == "1" ]]; then echo "  kept $TMP"; else rm -rf "$TMP"; fi
  if [[ $code -eq 0 && $FAILED -eq 0 ]]; then echo; echo "PRE-STAGE CHECK PASSED"; else echo; echo "PRE-STAGE CHECK FAILED" >&2; [[ $code -eq 0 ]] && code=1; fi
  exit $code
}
trap cleanup EXIT
trap 'exit 130' INT TERM

wait_for() {  # url seconds label pid
  local deadline=$((SECONDS + $2))
  until curl -fsS -o /dev/null "$1" 2>/dev/null; do
    if ! kill -0 "$4" 2>/dev/null; then fail "$3 exited before becoming healthy"; exit 1; fi
    if (( SECONDS >= deadline )); then fail "$3 not healthy after $2 s ($1)"; exit 1; fi
    sleep 0.5
  done
  ok "$3 is up ($1)"
}

port_free() { ! curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$1/" 2>/dev/null; }

say "Setup"
[[ -n "${PYTHON:-}" ]] || { fail "no python found; set PYTHON="; exit 1; }
"$PYTHON" -c 'import fastapi, uvicorn' 2>/dev/null || { fail "$PYTHON lacks backend deps: pip install -r backend/requirements-dev.txt"; exit 1; }
command -v node >/dev/null || { fail "node not found"; exit 1; }
port_free "$API_PORT" || { fail "port $API_PORT is busy (set API_PORT=)"; exit 1; }
port_free "$WEB_PORT" || { fail "port $WEB_PORT is busy (set WEB_PORT=)"; exit 1; }
ok "python: $PYTHON"
ok "fresh GPS_DB_PATH: $GPS_DB_PATH"

# Run a child in its own session so stop() can kill the whole group. macOS has no setsid(1): use perl's POSIX::setsid.
if command -v setsid >/dev/null; then SETSID=(setsid)
else SETSID=(perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV or die "exec $ARGV[0]: $!"' --); fi

start_api() {  # $1: SAFEZONE_DEMO value ("" = off, 1 = on)
  ( cd "$ROOT/backend" && exec env -u SAFEZONE_DEMO ${1:+SAFEZONE_DEMO=$1} \
      SAFEZONE_CORS_ORIGINS="$WEB,http://localhost:${WEB_PORT}" \
      "${SETSID[@]}" "$PYTHON" -m uvicorn main:app --host 127.0.0.1 --port "$API_PORT" ) >>"$TMP/api.log" 2>&1 &
  API_PID=$!
  wait_for "$API/health" 30 "API" "$API_PID"
}

say "Starting API (demo mode off, CORS = frontend origin only)"
start_api ""

say "Building and starting frontend (NEXT_PUBLIC_API_BASE_URL=$API)"
cd "$ROOT/frontend"
[[ -d node_modules ]] || npm ci --no-audit --no-fund >"$TMP/npm.log" 2>&1
if [[ "${SKIP_BUILD:-}" != "1" ]]; then
  NEXT_PUBLIC_API_BASE_URL="$API" npx next build >"$TMP/build.log" 2>&1 || { tail -n 40 "$TMP/build.log"; fail "next build failed"; exit 1; }
  ok "next build"
fi
( NEXT_PUBLIC_API_BASE_URL="$API" exec "${SETSID[@]}" npx next start -H 127.0.0.1 -p "$WEB_PORT" ) >"$TMP/web.log" 2>&1 &
WEB_PID=$!
wait_for "$WEB/" 90 "frontend" "$WEB_PID"
cd "$ROOT"

say "Frontend pages and wiring"
for page in / /demo /simulator /checkin/not-a-real-token; do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$WEB$page")
  [[ "$code" == "200" ]] && ok "GET $page -> 200" || fail "GET $page -> $code"
done
if grep -rqs --include='*.js' -F "$API" "$ROOT/frontend/.next/static"; then ok "built JS calls $API"
else fail "built JS does not contain $API (stale build? rerun without SKIP_BUILD)"; fi

say "API safety checks"
health=$(curl -fsS "$API/health")
[[ "$health" == *'"demo":false'* ]] && ok "/health: $health" || fail "/health should report demo:false, got $health"
acao=$(curl -s -D - -o /dev/null -H "Origin: $WEB" "$API/health" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}')
[[ "$acao" == "$WEB" ]] && ok "CORS allows the frontend origin" || fail "CORS header for $WEB was '$acao'"
acao=$(curl -s -D - -o /dev/null -H "Origin: https://evil.example" "$API/health" | tr -d '\r' | awk -F': ' 'tolower($1)=="access-control-allow-origin"{print $2}')
[[ -z "$acao" ]] && ok "CORS refuses a foreign origin" || fail "CORS allowed https://evil.example ($acao)"
for check in "POST /demo/reset" "GET /patients/$PATIENT/contacts"; do
  method=${check%% *}; path=${check#* }
  code=$(curl -s -o /dev/null -w '%{http_code}' -X "$method" -H 'Content-Type: application/json' -d '{}' "$API$path")
  [[ "$code" == "404" ]] && ok "$check -> 404 (demo off)" || fail "$check -> $code, expected 404 with demo off"
done

say "Wandering scenario smoke test"
# Safe zone around home and the park; the wandering loop lies ~190 m east, outside it.
curl -fsS -X PUT "$API/patients/$PATIENT/safe-zones" -H 'Content-Type: application/json' \
  -d '{"zones":[{"name":"Home and park","latitude":51.50675,"longitude":-0.12825,"radius_m":120}]}' >/dev/null
ok "safe zone set"
"$PYTHON" "$ROOT/simulator/simulate.py" --scenario wandering --api "$API" --patient "$PATIENT" --interval 0 >"$TMP/simulator.log" 2>&1 \
  || { fail "simulator exited non-zero"; exit 1; }
sent=$(grep -c 'HTTP 201' "$TMP/simulator.log" || true)
ok "simulator sent $sent readings"

API="$API" PATIENT="$PATIENT" SENT="$sent" "$PYTHON" - <<'PY' || FAILED=1
import json, os, sys, urllib.request
api, patient, sent = os.environ['API'], os.environ['PATIENT'], int(os.environ['SENT'])
get = lambda path: json.load(urllib.request.urlopen(api + path, timeout=5))
history = get(f'/patients/{patient}/history?limit=2000')
risk = get(f'/patients/{patient}/risk')
alerts = get(f'/patients/{patient}/alerts')
checks = [
    (sent == 157, f'simulator sent 157 readings (got {sent})'),
    (len(history) == sent, f'history stored every reading ({len(history)}/{sent})'),
    (all(p['scenario'] == 'wandering' for p in history), 'every stored reading is tagged wandering'),
    (risk['geofence_state'] == 'outside' and risk['risk_level'] == 'REVIEW', f"latest risk is outside/REVIEW (got {risk['geofence_state']}/{risk['risk_level']})"),
    (len(alerts) == 1 and alerts[0]['acknowledged_at'] is None, f'exactly one open exit alert (got {len(alerts)})'),
]
bad = 0
for passed, text in checks:
    print(('  ok   ' if passed else '  FAIL ') + text)
    bad += not passed
sys.exit(1 if bad else 0)
PY
[[ $FAILED -eq 0 ]] || exit 1

say "Alert ladder: incident and mock LINE step (demo mode off)"
API="$API" PATIENT="$PATIENT" "$PYTHON" "$ROOT/scripts/prestage_ladder.py" opened || { fail "ladder: incident not opened as expected"; exit 1; }

say "Alert ladder: restart API with SAFEZONE_DEMO=1 (same DB), advance the demo clock, Found"
stop "$API_PID"; API_PID=""
start_api 1
API="$API" PATIENT="$PATIENT" "$PYTHON" "$ROOT/scripts/prestage_ladder.py" escalate-and-find || { fail "ladder: escalation or Found failed"; exit 1; }
