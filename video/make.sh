#!/usr/bin/env bash
# Rebuilds the demo video against a running DataCapy (starting one if needed): makes the narration, records
# the app and the title cards, and writes video/out/datacapy-demo.mp4.
# Before running: .env points at your workspace, the sample day is fed in (python -m demo.feed http://localhost:8000)
# and no recalls are logged yet today. Needs Node with Playwright (Chromium), ffmpeg, and ELEVENLABS_API_KEY.
set -euo pipefail
cd "$(dirname "$0")/.."
PY=${PYTHON:-python}
PORT=${PORT:-8000}
mkdir -p video/build
if ! curl -sf "localhost:$PORT/api/health" > /dev/null; then
  PORT=$PORT "$PY" -m app.main > video/build/server.log 2>&1 &
  SERVER=$!
  trap 'kill $SERVER' EXIT
  until curl -sf "localhost:$PORT/api/health" > /dev/null; do sleep 0.5; done
fi
node video/tts.js
DATACAPY_URL="http://localhost:$PORT" node video/record.js
