# Detailed Setup Guide

## Step-by-Step Installation

### 1. Environment Setup

Choose one of the following methods to create a virtual environment:

**Option A: Using Conda (Recommended for data science projects)**

```bash
# Create a new conda environment with Python 3.10
conda create -n bi-agent python=3.10 -y

# Activate the conda environment
conda activate bi-agent
```

**Option B: Using venv**

```bash
# Create a virtual environment
python -m venv venv

# Activate the virtual environment
# On macOS/Linux:
source venv/bin/activate
# On Windows:
venv\Scripts\activate
```

### 2. Install Dependencies

```bash
pip install -r requirements.txt
```

### 3. Configure Environment Variables

Create a `.env` file in the root directory:
```bash
OPENAI_API_KEY=sk-your-api-key-here
OPENAI_MODEL=gpt-4-turbo-preview
```

### 4. Verify Installation

Test the backend:
```bash
cd backend
python -c "from services.bi_agent import BIAgent; print('Backend OK')"
```

### 5. Start Services

**Backend (Terminal 1):**
```bash
cd backend
uvicorn main:app --reload
```

**Frontend (Terminal 2):**
```bash
streamlit run frontend/app.py
```

## Troubleshooting

### Common Issues

1. **Import Errors**: Make sure you're in the project root directory and all dependencies are installed.

2. **OpenAI API Errors**: Verify your API key is correct and you have credits/quota available.

3. **Port Already in Use**: Change the port in the startup commands:
   - Backend: `--port 8001`
   - Frontend: `--server.port 8502`

4. **CORS Errors**: The backend includes CORS middleware, but if you encounter issues, check the `allow_origins` setting in `backend/main.py`.

## Testing with Sample Data

1. Create a sample CSV file (`sample_data.csv`):
```csv
date,product,sales,region
2024-01-01,Product A,1000,North
2024-01-02,Product B,1500,South
2024-01-03,Product A,1200,East
```

2. Upload it through the Streamlit interface

3. Follow the workflow:
   - Upload → Clean → Generate Dashboard → Export

