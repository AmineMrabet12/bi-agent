#!/bin/bash

# Start FastAPI backend
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000

