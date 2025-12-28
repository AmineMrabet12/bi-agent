# Project Structure

```
agent-bi/
├── backend/                    # FastAPI Backend
│   ├── __init__.py
│   ├── main.py                # FastAPI application with all endpoints
│   ├── models/                # Pydantic models
│   │   ├── __init__.py
│   │   └── schemas.py         # Data models and schemas
│   ├── services/              # Business logic services
│   │   ├── __init__.py
│   │   ├── bi_agent.py        # OpenAI BI Agent service
│   │   ├── data_processor.py  # Data ingestion and processing
│   │   └── dashboard_generator.py  # Dashboard creation with Plotly
│   └── utils/                 # Utility functions
│       ├── __init__.py
│       └── database.py        # Database connection utilities
│
├── frontend/                   # Streamlit Frontend
│   └── app.py                 # Main Streamlit application
│
├── requirements.txt           # Python dependencies
├── README.md                  # Main documentation
├── SETUP.md                   # Detailed setup guide
├── QUICKSTART.md              # Quick start guide
├── .env.example               # Environment variables template
├── .gitignore                 # Git ignore rules
├── start_backend.sh           # Backend startup script
└── start_frontend.sh          # Frontend startup script
```

## Key Components

### Backend (FastAPI)

1. **main.py**: 
   - `/api/upload` - File upload endpoint
   - `/api/upload-sql` - SQL query endpoint
   - `/api/analyze` - Data analysis endpoint
   - `/api/apply-cleaning` - Apply cleaning operations
   - `/api/generate-dashboard` - Generate dashboard
   - `/api/dashboard/{id}` - Get dashboard
   - `/api/data/{session_id}` - Get data

2. **bi_agent.py**: 
   - Uses OpenAI API for data analysis
   - Generates cleaning proposals
   - Creates dashboard configurations
   - Generates insights

3. **data_processor.py**:
   - Handles CSV, Excel, SQL data loading
   - Data summary generation
   - Cleaning operations application

4. **dashboard_generator.py**:
   - Creates Plotly visualizations
   - Supports multiple chart types
   - Generates interactive dashboards

### Frontend (Streamlit)

1. **app.py**:
   - Multi-page interface (Upload, Cleaning, Dashboard, Export)
   - File upload with preview
   - SQL database connection
   - Interactive cleaning approval
   - Dashboard visualization
   - Export functionality

## Data Flow

1. **Upload** → File/SQL → FastAPI → Store in memory → Return summary
2. **Analyze** → FastAPI → BI Agent → OpenAI API → Return cleaning proposal
3. **Clean** → User approval → FastAPI → Apply operations → Store cleaned data
4. **Dashboard** → FastAPI → BI Agent → Generate config → Create charts → Return dashboard
5. **Export** → Download JSON/CSV

## Session Management

- Each upload creates a unique `session_id`
- Data stored in-memory dictionaries (use Redis/DB in production)
- Session persists across frontend pages
- Cleaned data stored separately from original

