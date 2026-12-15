#!/usr/bin/env bash
# Agent BI: one-command local runner.
#
#   ./run.sh          install what's missing, start Postgres (Docker, :5433), backend (:8000) + frontend (:3000)
#   ./run.sh test     run the backend smoke test (Claude mocked, no API key / no cost)
#                     and a production build of the frontend
#   ./run.sh setup    only install dependencies
#   ./run.sh db       only start the database
#
# Requires: Python 3.10-3.13, Node.js 18+, npm and Docker (for the database).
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

env_get() { grep -E "^$1=" "$ROOT/.env" 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }

# Set KEY=value in .env: fills an existing empty line, otherwise appends.
env_set() {
  if grep -qE "^$1=" "$ROOT/.env"; then
    local tmp; tmp="$(mktemp)"
    awk -v k="$1" -v v="$2" 'BEGIN{FS=OFS="="} $1==k && !done {print k "=" v; done=1; next} {print}' "$ROOT/.env" > "$tmp"
    cat "$tmp" > "$ROOT/.env" && rm -f "$tmp"
  else
    echo "$1=$2" >> "$ROOT/.env"
  fi
}

# First run: add database credentials and the sign-in secret to .env (random, never printed).
ensure_db_env() {
  local added=0
  [ -n "$(env_get POSTGRES_USER)" ] || env_set POSTGRES_USER agentbi
  [ -n "$(env_get POSTGRES_DB)" ]   || env_set POSTGRES_DB agentbi
  [ -n "$(env_get POSTGRES_PORT)" ] || env_set POSTGRES_PORT 5433
  if [ -z "$(env_get POSTGRES_PASSWORD)" ]; then
    env_set POSTGRES_PASSWORD "$(openssl rand -hex 24)"; added=1
  fi
  if [ -z "$(env_get DATABASE_URL)" ]; then
    env_set DATABASE_URL "postgresql+psycopg2://$(env_get POSTGRES_USER):$(env_get POSTGRES_PASSWORD)@127.0.0.1:$(env_get POSTGRES_PORT)/$(env_get POSTGRES_DB)"
    added=1
  fi
  if [ -z "$(env_get AUTH_SECRET)" ]; then
    env_set AUTH_SECRET "$(openssl rand -hex 32)"; added=1
  fi
  [ "$added" = 1 ] && info "Added database credentials and AUTH_SECRET to .env"
  chmod 600 "$ROOT/.env"
}

start_db() {
  command -v docker >/dev/null 2>&1 || fail "Docker not found: install Docker Desktop (https://www.docker.com/products/docker-desktop)."
  docker info >/dev/null 2>&1 || fail "Docker is not running: start Docker Desktop, then try again."
  ensure_db_env
  info "Starting Postgres (Docker, port $(env_get POSTGRES_PORT))"
  (cd "$ROOT" && docker compose --env-file "$ROOT/.env" up -d --wait db >/dev/null) \
    || fail "Postgres did not start. See: docker compose logs db"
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
  info "Backend feature test: teams, live data, sharing, billing, alerts, SSO (all external services mocked)"
  (cd "$ROOT" && "$PY" backend/tests/features_test.py)
  info "Backend Data Lab test: cloud connections, roles, plan limits, credential broker (AWS simulated)"
  (cd "$ROOT" && "$PY" backend/tests/datalab_test.py)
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

  start_db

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
  setup) setup; ensure_db_env ;;
  db)    start_db ;;
  test)  setup; run_tests ;;
  start) setup; start ;;
  *) echo "Usage: ./run.sh [start|test|setup]"; exit 1 ;;
esac
