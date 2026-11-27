#!/usr/bin/env bash
# One command for the live demo: API (demo mode), tunnel, LINE webhook and frontend.
#   ./scripts/demo.sh
# Reads .env from the repo root or backend/. Needed for LINE: LINE_CHANNEL_ACCESS_TOKEN, LINE_CHANNEL_SECRET,
# SAFEZONE_DEMO_LINE_USER_ID (your own LINE user ID: the demo companions' messages arrive there) and
# NGROK_DOMAIN (your free static ngrok domain, e.g. something.ngrok-free.dev). Without NGROK_DOMAIN there is no tunnel.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .venv/bin/activate ] && . .venv/bin/activate
set -a
[ -f .env ] && . ./.env
[ -f backend/.env ] && . ./backend/.env
set +a

export SAFEZONE_DEMO=1
PIDS=()
cleanup() { trap - EXIT INT TERM; echo; echo "Stopping demo..."; for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT INT TERM

uvicorn backend.main:app --port 8000 & PIDS+=($!)

if [ -n "${NGROK_DOMAIN:-}" ] && command -v ngrok >/dev/null; then
  ngrok http --url="$NGROK_DOMAIN" 127.0.0.1:8000 --log=stdout >/tmp/safezone-ngrok.log 2>&1 & PIDS+=($!)
  sleep 4
  if [ -n "${LINE_CHANNEL_ACCESS_TOKEN:-}" ]; then
    python3 -m backend.line_notify set-webhook "https://$NGROK_DOMAIN/line/webhook" || echo "Could not set the LINE webhook; set it in the LINE console."
  fi
else
  echo "No NGROK_DOMAIN (or ngrok missing): LINE cannot reach this machine, so buttons will not work."
fi
[ -z "${SAFEZONE_DEMO_LINE_USER_ID:-}" ] && echo "SAFEZONE_DEMO_LINE_USER_ID is not set: no LINE messages will be sent to you during the demo."

(cd frontend && npm run dev) & PIDS+=($!)
echo "Demo console: http://localhost:3000/demo   (Ctrl+C stops everything)"
wait
