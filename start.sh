#!/usr/bin/env bash
# --------------------------------------------------
# start.sh -- Run ProDataViz on this machine, for development
#   1. installs the dependencies of the API (uv) and of the site (npm)
#   2. builds data/prodataviz.db from the open data, if it is missing
#   3. starts the API on port 8000 and the site on port 3000
# Stops at once if a port is taken: it never closes another program.
# --------------------------------------------------
set -euo pipefail

FE_PORT=3000 # the API only accepts the site from this port (backend/app/main.py)
BE_PORT=8000
ROOT_DIR="$(cd -- "$(dirname -- "$0")" >/dev/null && pwd)"

die() { echo "[!] $*" >&2; exit 1; }

for tool in uv node npm; do
  command -v "$tool" >/dev/null || die "$tool is not installed. See the README."
done

for port in "$BE_PORT" "$FE_PORT"; do
  # bash opens the connection itself: no other tool needed
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    die "Port $port is already in use. Free it, then run this script again."
  fi
done

# -- Dependencies and data --------------------------

cd "$ROOT_DIR/backend"
echo ">> API dependencies"
uv sync --quiet
if [[ ! -f "$ROOT_DIR/data/prodataviz.db" ]]; then
  echo ">> Building the database"
  uv run scripts/seed.py
fi

cd "$ROOT_DIR/frontend"
if [[ ! -d node_modules || package-lock.json -nt node_modules/.package-lock.json ]]; then
  echo ">> Site dependencies"
  npm ci --no-audit --no-fund
fi

# -- Both servers -----------------------------------

cleanup() {
  trap - EXIT INT TERM
  kill "${PIDS[@]}" 2>/dev/null || true
  wait 2>/dev/null || true
}
PIDS=()
trap cleanup EXIT INT TERM

cd "$ROOT_DIR/backend"
.venv/bin/python -m uvicorn app.main:app --reload --port "$BE_PORT" &
PIDS+=($!)

cd "$ROOT_DIR/frontend"
NEXT_PUBLIC_API_URL="http://localhost:$BE_PORT" node_modules/.bin/next dev -p "$FE_PORT" &
PIDS+=($!)

echo ""
echo "  Site -> http://localhost:${FE_PORT}/projects/prodataviz/fr/"
echo "  API  -> http://localhost:${BE_PORT}/api/docs"
echo "  Ctrl+C stops both."
echo ""

# If one of them stops, stop the other.
wait -n
