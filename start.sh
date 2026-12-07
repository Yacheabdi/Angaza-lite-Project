#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
AI_DIR="$ROOT/ai"
pids=()
kill_tree() {
local pid="$1"
local child
for child in $(pgrep -P "$pid" 2>/dev/null || true); do
kill_tree "$child"
done
kill "$pid" 2>/dev/null || true
}
cleanup() {
trap - EXIT INT TERM
if [ "${#pids[@]}" -gt 0 ]; then
for pid in "${pids[@]}"; do
kill_tree "$pid"
done
fi
wait 2>/dev/null || true
}
trap cleanup EXIT INT TERM
npm --prefix "$ROOT/server" install --no-audit --no-fund
npm --prefix "$ROOT/web" install --no-audit --no-fund
if [ ! -x "$AI_DIR/.venv/bin/python" ]; then
python3 -m venv "$AI_DIR/.venv"
fi
PYTHON="$AI_DIR/.venv/bin/python"
if ! "$PYTHON" -c "import fastapi, uvicorn, multipart, cv2, numpy" >/dev/null 2>&1; then
"$PYTHON" -m pip install -r "$AI_DIR/requirements.txt"
fi
npm --prefix "$ROOT/server" run dev &
pids+=($!)
"$PYTHON" -m uvicorn main:app --reload --port 8001 --app-dir "$AI_DIR" &
pids+=($!)
npm --prefix "$ROOT/web" run dev &
pids+=($!)
wait
