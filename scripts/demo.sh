#!/usr/bin/env bash
# One command for the live demo: API (demo mode), tunnel, LINE webhook and frontend.
#   ./scripts/demo.sh
# Reads .env from the repo root or backend/. Needed for LINE: LINE_CHANNEL_ACCESS_TOKEN, LINE_CHANNEL_SECRET,
# SAFEZONE_DEMO_LINE_USER_ID (your own LINE user ID: the demo companions' messages arrive there) and
# NGROK_DOMAIN (your free static ngrok domain, e.g. something.ngrok-free.dev). Without NGROK_DOMAIN there is no tunnel.
set -euo pipefail
cd "$(dirname "$0")/.."
# Put the venv's python first on PATH. Not "activate": it hardcodes the folder the venv was made in, so it breaks if the repo moves.
for venv in .venv backend/.venv; do [ -x "$venv/bin/python3" ] && { export PATH="$PWD/$venv/bin:$PATH"; break; }; done
if ! python3 -c 'import uvicorn' 2>/dev/null; then
  echo "uvicorn is not installed for $(command -v python3). Run: pip install -r backend/requirements.txt"; exit 1
fi
set -a
[ -f .env ] && . ./.env
[ -f backend/.env ] && . ./backend/.env
set +a

# Two copies share frontend/.next and break each other's pages ("page not found", no styling), so run only one.
for port in 8000 3000; do
  if lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Something is already running on port $port, probably the demo. Open http://localhost:3000/demo,"
    echo "or stop the other copy (Ctrl+C in its terminal) and run this again."
    exit 1
  fi
done

export SAFEZONE_DEMO=1
PIDS=()
cleanup() { trap - EXIT INT TERM; echo; echo "Stopping demo..."; for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT INT TERM

python3 -m uvicorn backend.main:app --port 8000 & PIDS+=($!)

NGROK_DOMAIN="${NGROK_DOMAIN#https://}"
if [ -n "$NGROK_DOMAIN" ] && command -v ngrok >/dev/null; then
  # A second ngrok on the same domain fails (ERR_NGROK_334), so reuse one that is already running.
  if curl -s --max-time 2 http://127.0.0.1:4040/api/tunnels 2>/dev/null | grep -q "https://$NGROK_DOMAIN\""; then
    echo "ngrok is already serving https://$NGROK_DOMAIN; using it."
  else
    ngrok http --url="$NGROK_DOMAIN" 127.0.0.1:8000 --log=stdout >/tmp/safezone-ngrok.log 2>&1 & NGROK_PID=$!; PIDS+=($NGROK_PID)
    sleep 4
    kill -0 "$NGROK_PID" 2>/dev/null || { echo "ngrok did not start:"; grep -m1 'ERROR' /tmp/safezone-ngrok.log || true; }
  fi
  if [ -n "${LINE_CHANNEL_ACCESS_TOKEN:-}" ]; then
    python3 -m backend.line_notify set-webhook "https://$NGROK_DOMAIN/line/webhook" || echo "Could not set the LINE webhook; set it in the LINE console."
  fi
else
  echo "No NGROK_DOMAIN (or ngrok missing): LINE cannot reach this machine, so buttons will not work."
fi
if ! [[ "${SAFEZONE_DEMO_LINE_USER_ID:-}" =~ ^U[0-9a-f]{32}$ ]]; then
  echo "SAFEZONE_DEMO_LINE_USER_ID is not a LINE user ID (U + 32 characters): demo prompts go to the LINE account that last sent \"join CODE\"."
fi

(cd frontend && npm run dev) & PIDS+=($!)
echo "Demo console: http://localhost:3000/demo   (Ctrl+C stops everything)"
wait
