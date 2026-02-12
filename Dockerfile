# Stage 1: Build the React Frontend
FROM node:20-alpine AS frontend-builder
WORKDIR /app
COPY frontend-react/package*.json ./
RUN npm ci
COPY frontend-react/ ./
# Build the app to generate static files in /app/dist
RUN npm run build

# Stage 2: Serve with FastAPI Backend
FROM python:3.10-slim

# Set working directory
WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Prevent Python from buffering stdout and stderr
ENV PYTHONUNBUFFERED=1

# Copy requirements and install python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy backend code
COPY backend/ backend/

# Copy frontend build artifacts from Stage 1 to backend static folder
# We place them in /app/backend/static to be served by FastAPI
COPY --from=frontend-builder /app/dist /app/backend/static

# Expose port (Cloud Run sets PORT env var)
EXPOSE 8080

# Environment variables
ENV PORT=8080

# Run FastAPI app
# We run from /app/backend so imports work, but pointing to main:app
WORKDIR /app/backend
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8080}"]
