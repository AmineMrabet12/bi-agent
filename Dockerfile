# Stage 1: Build the React Frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app
COPY frontend-react/package*.json ./
RUN npm ci
COPY frontend-react/ ./
# Build the app to generate static files in /app/dist
RUN npm run build

# Stage 2: Serve with Nginx + FastAPI (Supervisor)
FROM python:3.12-slim

# Set working directory
WORKDIR /app

# Install system dependencies
# nginx: for reverse proxy
# supervisor: to manage multiple processes
# gettext-base: for envsubst
RUN apt-get update && apt-get install -y --no-install-recommends \
    nginx \
    supervisor \
    gettext-base \
    netcat-openbsd \
    && rm -rf /var/lib/apt/lists/*

# Prevent Python from buffering stdout and stderr
ENV PYTHONUNBUFFERED=1 \
    APP_ENV=production \
    DATA_DIR=/app/data

# Copy requirements and install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt gunicorn

# Copy backend code
COPY backend/ backend/
RUN mkdir -p /app/data

# Copy frontend build artifacts from Stage 1 into backend static folder
COPY --from=frontend-builder /app/dist /app/backend/static

# Copy configuration files
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf
COPY nginx.conf /etc/nginx/nginx.conf.template

# Copy startup script
COPY start.sh .
RUN chmod +x start.sh

# Expose port (Cloud Run sets PORT env var)
EXPOSE 8080

# Environment variables
ENV PORT=8080

# Start Supervisor
CMD ["./start.sh"]
