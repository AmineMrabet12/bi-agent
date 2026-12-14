#!/usr/bin/env bash
# Agent BI: one-command local runner.
#
#   ./run.sh          install what's missing, then start backend (:8000) + frontend (:3000)
#   ./run.sh test     run the backend smoke test (Claude mocked, no API key / no cost)
#                     and a production build of the frontend
#   ./run.sh setup    only install dependencies
#
# Requires: Python 3.10-3.13, Node.js 18+ and npm.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VENV="$ROOT/.venv"
PY="$VENV/bin/python"
FRONT="$ROOT/frontend-react"

info() { printf '\033[1;34m▸\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

find_python() {
  for c in python3.12 python3.13 python3.11 python3.10 python3; do
    if command -v "$c" >/dev/null 2>&1; then
      v="$("$c" -c 'import sys; print("%d%02d" % sys.version_info[:2])')"
      if [ "$v" -ge 310 ] && [ "$v" -le 313 ]; then echo "$c"; return 0; fi
    fi
  done
  return 1
}

setup() {
  command -v npm >/dev/null 2>&1 || fail "npm not found: install Node.js 18+ (https://nodejs.org)."

  if [ ! -x "$PY" ]; then
    PYBIN="$(find_python)" || fail "Python 3.10-3.13 not found (pandas/numpy wheels don't support newer versions yet)."
    info "Creating virtualenv with $PYBIN"
    "$PYBIN" -m venv "$VENV"
  fi
  local stamp="$VENV/.requirements.sha"
  local sum; sum="$(shasum "$ROOT/requirements.txt" | cut -d' ' -f1)"
  if [ ! -f "$stamp" ] || [ "$(cat "$stamp")" != "$sum" ]; then
    info "Installing Python dependencies"
    "$PY" -m pip install --quiet --upgrade pip
    "$PY" -m pip install --quiet -r "$ROOT/requirements.txt" httpx
    echo "$sum" > "$stamp"
  fi

  if [ ! -d "$FRONT/node_modules" ] || [ "$FRONT/package-lock.json" -nt "$FRONT/node_modules/.package-lock.json" ]; then
    info "Installing frontend dependencies"
    (cd "$FRONT" && npm install --no-audit --no-fund)
  fi

  if [ ! -f "$ROOT/.env" ]; then
    warn "No .env found: copying .env.example (fill in ANTHROPIC_API_KEY to enable AI features)."
    cp "$ROOT/.env.example" "$ROOT/.env"
  fi
}

check_env() {
  local key
  key="$(grep -E '^(ANTHROPIC_API_KEY|CLAUDE_API_KEY)=' "$ROOT/.env" | cut -d= -f2- | tr -d '[:space:]"' | head -c 8 || true)"
  [ -n "$key" ] || warn "No Claude API key in .env: the app runs, but AI steps (dashboard, cleaning, report…) will return 503."
  if grep -qE '^CLAUDE_MODEL=claude-3' "$ROOT/.env"; then
    warn "CLAUDE_MODEL in .env points to a retired model; set it to claude-sonnet-5-5 or remove the line."
  fi
}

run_tests() {
  info "Backend smoke test (Claude mocked)"
  (cd "$ROOT" && "$PY" backend/tests/smoke_test.py)
  info "Frontend type-check + production build"
  (cd "$FRONT" && npm run build --silent >/dev/null && rm -rf dist)
  info "All tests passed"
}

kill_tree() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

start() {
  check_env
  for port in 8000 3000; do
    if lsof -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      fail "Port $port is already in use. Stop the other process first."
    fi
  done

  pids=()
  cleanup() {
    trap - INT TERM EXIT
    info "Stopping…"
    for p in ${pids[@]+"${pids[@]}"}; do kill_tree "$p"; done
    wait 2>/dev/null || true
  }
  trap cleanup INT TERM EXIT

  info "Starting API server (port 8000)"
  (cd "$ROOT/backend" && exec "$VENV/bin/uvicorn" main:app --reload --host 127.0.0.1 --port 8000) &
  pids+=($!)

  for _ in $(seq 1 60); do
    curl -fs http://127.0.0.1:8000/api/health >/dev/null 2>&1 && break
    sleep 0.5
  done
  curl -fs http://127.0.0.1:8000/api/health >/dev/null 2>&1 || fail "Backend did not start (see the log above)."

  info "Starting frontend on http://localhost:3000"
  (cd "$FRONT" && exec npm run dev -- --host 127.0.0.1 --port 3000 --strictPort) &
  pids+=($!)

  printf "\n  \033[1;32m➜  Open the app:  http://localhost:3000\033[0m\n     API docs:      http://127.0.0.1:8000/docs\n     Press Ctrl+C to stop.\n\n"
  wait
}

case "${1:-start}" in
  setup) setup ;;
  test)  setup; run_tests ;;
  start) setup; start ;;
  *) echo "Usage: ./run.sh [start|test|setup]"; exit 1 ;;
esac
