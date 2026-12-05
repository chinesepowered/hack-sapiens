#!/usr/bin/env bash
# Rebuilds the demo video: loads the sample day in demo mode, makes the narration, records the app and the
# title cards, and writes video/out/datacapy-demo.mp4.
# Needs the Python requirements, Node with Playwright (Chromium), ffmpeg, and ELEVENLABS_API_KEY for the narration.
set -euo pipefail
cd "$(dirname "$0")/.."
PY=${PYTHON:-python}
PORT=${PORT:-8020}
export DATACAPY_OFFLINE=1 DATACAPY_DATA_DIR="$PWD/video/build/data"
mkdir -p video/build
"$PY" -m demo.seed --reset
PORT=$PORT "$PY" -m app.main > video/build/server.log 2>&1 &
SERVER=$!
trap 'kill $SERVER' EXIT
until curl -sf "localhost:$PORT/api/health" > /dev/null; do sleep 0.5; done
node video/tts.js
DATACAPY_URL="http://localhost:$PORT" node video/record.js
