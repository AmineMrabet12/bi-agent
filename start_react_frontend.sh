#!/bin/bash

# Start React Frontend
cd frontend-react

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo "Installing dependencies..."
    npm install
fi

echo "Starting React frontend on http://localhost:3000"
npm run dev

