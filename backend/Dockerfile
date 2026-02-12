# Use an official Python runtime as a parent image
FROM python:3.10-slim

# Set the working directory in the container
WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y \
    build-essential \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Prevent Python from buffering stdout and stderr
ENV PYTHONUNBUFFERED=1

# Copy the requirements file into the container at /app
COPY requirements.txt .

# Install any needed packages specified in requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy the backend code into the container at /app/backend
COPY backend/ backend/

# Change working directory to /app/backend so imports like 'from services...' work
WORKDIR /app/backend

# Make port 8000 available to the world outside this container
EXPOSE 8000

# Run app.py when the container launches
# Run app.py when the container launches
# Use shell form to allow variable expansion
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
