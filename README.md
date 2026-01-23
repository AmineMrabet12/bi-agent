# BI Agent - Intelligent Business Intelligence Dashboard Generator

A comprehensive BI Agent application that uses AI to analyze data, clean it, and generate interactive dashboards.

## Features

- **Multi-format Data Import**: Support for CSV, Excel, and SQL databases
- **AI-Powered Data Cleaning**: Intelligent data cleaning with interactive approval workflow
- **Advanced Dashboard Generation**: Automatically creates comprehensive dashboards with advanced visualizations
- **Export Functionality**: Save dashboards and cleaned data
- **Interactive UI**: Choose between Streamlit or modern React + TypeScript frontend

## Architecture

- **Backend**: FastAPI with OpenAI API integration for BI Agent reasoning
- **Frontend Options**:
  - Streamlit (Python-based, simple setup)
  - React + TypeScript (Modern, animated, single-page UI) ⭐ **NEW**
- **AI Agent**: Uses OpenAI's reasoning API to analyze data and generate insights

## Setup

### Prerequisites
- Python 3.8 or higher
- Node.js 18+ and npm (for React frontend)
- OpenAI API key (for GPT-4 access)
- Conda (optional, recommended) or venv

### Installation

1. Clone the repository and navigate to the project directory:
```bash
cd agent-bi
```

2. Create and activate a virtual environment:

**Using Conda (Recommended):**
```bash
conda create -n bi-agent python=3.10 -y
conda activate bi-agent
```

**Using venv:**
```bash
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
```

3. Install dependencies:
```bash
pip install -r requirements.txt
```

4. Configure environment variables:
```bash
cp .env.example .env
# Edit .env and add your OpenAI API key:
# OPENAI_API_KEY=your_openai_api_key_here
```

### Running the Application

**Option 1: Using the provided scripts**

1. Start the FastAPI backend (in one terminal):
```bash
./start_backend.sh
# Or manually:
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

2. Start a frontend (choose one):

**React Frontend (Recommended):**
```bash
cd frontend-react
npm install
npm run dev
# Opens at http://localhost:3000
```

**Streamlit Frontend:**
```bash
./start_frontend.sh
# Or manually:
streamlit run frontend/app.py --server.port 8501
# Opens at http://localhost:8501
```

See [REACT_SETUP.md](./REACT_SETUP.md) for detailed React setup instructions.

**Option 2: Manual startup**

1. Terminal 1 - Backend:
```bash
cd backend
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

2. Terminal 2 - Frontend:
```bash
streamlit run frontend/app.py --server.port 8501
```

The application will be available at:
- **Frontend**: http://localhost:8501
- **Backend API**: http://localhost:8000
- **API Docs**: http://localhost:8000/docs

## Usage

1. Upload your data file (CSV, Excel) or connect to a SQL database
2. Review the data preview
3. Let the BI Agent analyze and suggest cleaning operations
4. Approve or modify the cleaning suggestions
5. Generate and view the interactive dashboard
6. Export the dashboard and cleaned data

## Project Structure

```
agent-bi/
├── backend/
│   ├── main.py                 # FastAPI application
│   ├── services/
│   │   ├── bi_agent.py        # OpenAI BI Agent service
│   │   ├── data_processor.py  # Data ingestion and processing
│   │   └── dashboard_generator.py  # Dashboard creation
│   ├── models/
│   │   └── schemas.py         # Pydantic models
│   └── utils/
│       └── database.py        # Database utilities
├── frontend/
│   └── app.py                 # Streamlit application
├── requirements.txt
└── README.md
```

