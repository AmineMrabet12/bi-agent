#!/bin/bash
set -e

# Default PORT to 8080 if not set (Cloud Run sets this)
export PORT=${PORT:-8080}

echo "Configuring Nginx to listen on port $PORT..."
# Replace ${PORT} in nginx.conf template and output to actual config
envsubst '${PORT}' < /etc/nginx/nginx.conf.template > /etc/nginx/nginx.conf

echo "Starting Supervisor (Nginx + Uvicorn)..."
exec supervisord -c /etc/supervisor/conf.d/supervisord.conf
