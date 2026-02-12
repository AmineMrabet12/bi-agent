#!/bin/bash
set -e

# Ensure PORT is set
PORT="${PORT:-8080}"

echo "Starting BI Agent Backend on port $PORT..."
exec uvicorn main:app --host 0.0.0.0 --port "$PORT" --log-level info
