import os
import sys

# Add the backend directory to python path so that imports inside backend work
sys.path.append(os.path.join(os.path.dirname(os.path.dirname(__file__)), 'backend'))

from backend.main import app

# Vercel requires the app instance to be available here.
