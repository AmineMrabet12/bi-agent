from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
import os
import tempfile
import json
import pandas as pd
import numpy as np
from dotenv import load_dotenv

from services.data_processor import DataProcessor
from services.bi_agent import BIAgent
from services.dashboard_generator import DashboardGenerator
from models.schemas import DataSource, CleaningProposal, DashboardResponse

load_dotenv()

app = FastAPI(title="BI Agent API", version="1.0.0")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize services
data_processor = DataProcessor()
bi_agent = BIAgent(
    api_key=os.getenv("OPENAI_API_KEY"),
    model=os.getenv("OPENAI_MODEL", "gpt-4-turbo-preview")
)
dashboard_generator = DashboardGenerator()

# In-memory storage (in production, use Redis or database)
data_storage = {}
cleaning_proposals = {}
cleaned_data_storage = {}
dashboards = {}

@app.get("/")
async def root():
    return {"message": "BI Agent API is running"}

@app.post("/api/upload")
async def upload_file(file: UploadFile = File(...)):
    """Upload and process data file"""
    try:
        # Read file content
        contents = await file.read()
        file_extension = file.filename.split('.')[-1].lower()
        
        # Load data
        if file_extension == "csv":
            df = data_processor.load_from_bytes(contents, "csv")
        elif file_extension in ["xlsx", "xls"]:
            df = data_processor.load_from_bytes(contents, file_extension)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported file type: {file_extension}")
        
        # Generate session ID
        import uuid
        session_id = str(uuid.uuid4())
        
        # Store data
        data_storage[session_id] = {
            "dataframe": df.to_dict(orient="records"),
            "columns": list(df.columns),
            "shape": tuple(int(x) for x in df.shape)
        }
        
        # Get data summary
        summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_dict(orient="records")
        
        # Convert numpy types in sample_data to native Python types
        for record in sample_data:
            for key, value in record.items():
                if isinstance(value, (np.integer, np.int64, np.int32)):
                    record[key] = int(value)
                elif isinstance(value, (np.floating, np.float64, np.float32)):
                    record[key] = float(value)
                elif isinstance(value, np.bool_):
                    record[key] = bool(value)
                elif pd.isna(value):
                    record[key] = None
        
        return {
            "session_id": session_id,
            "summary": summary,
            "sample_data": sample_data,
            "columns": list(df.columns),
            "shape": tuple(int(x) for x in df.shape)
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error processing file: {str(e)}")

@app.post("/api/analyze")
async def analyze_data(request: Dict[str, Any]):
    """Analyze data and propose cleaning operations"""
    try:
        session_id = request.get("session_id")
        if not session_id or session_id not in data_storage:
            raise HTTPException(status_code=404, detail="Session not found")
        
        # Reconstruct dataframe
        df_data = data_storage[session_id]["dataframe"]
        df = pd.DataFrame(df_data)
        
        # Get summary
        summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        
        # Analyze with BI Agent
        analysis = bi_agent.analyze_data(summary, sample_data)
        
        # Store proposal
        cleaning_proposals[session_id] = analysis
        
        return {
            "session_id": session_id,
            "proposal": analysis
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error analyzing data: {str(e)}")

@app.post("/api/apply-cleaning")
async def apply_cleaning(request: Dict[str, Any]):
    """Apply cleaning operations to data"""
    try:
        session_id = request.get("session_id")
        operations = request.get("operations", [])
        
        if not session_id or session_id not in data_storage:
            raise HTTPException(status_code=404, detail="Session not found")
        
        # Reconstruct dataframe
        df_data = data_storage[session_id]["dataframe"]
        df = pd.DataFrame(df_data)
        
        # Apply cleaning operations
        cleaned_df = data_processor.apply_cleaning_operations(df, operations)
        
        # Store cleaned data
        cleaned_data_storage[session_id] = {
            "dataframe": cleaned_df.to_dict(orient="records"),
            "columns": list(cleaned_df.columns),
            "shape": tuple(int(x) for x in cleaned_df.shape)  # Convert to Python ints
        }
        
        # Get cleaned summary
        cleaned_summary = data_processor.get_data_summary(cleaned_df)
        
        return {
            "session_id": session_id,
            "summary": cleaned_summary,
            "shape": tuple(int(x) for x in cleaned_df.shape),  # Convert to Python ints
            "columns": list(cleaned_df.columns)
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error applying cleaning: {str(e)}")

@app.post("/api/generate-dashboard")
async def generate_dashboard(request: Dict[str, Any]):
    """Generate dashboard from cleaned data"""
    try:
        session_id = request.get("session_id")
        
        if not session_id:
            raise HTTPException(status_code=400, detail="Session ID is required")
        
        # Check if we have cleaned data, if not, try to use original data as fallback
        if session_id not in cleaned_data_storage:
            # Check if we have original data but not cleaned data
            if session_id in data_storage:
                # Use original data as fallback (user might have skipped cleaning)
                df_data = data_storage[session_id]["dataframe"]
                df = pd.DataFrame(df_data)
                # Store it as cleaned data for consistency
                cleaned_data_storage[session_id] = {
                    "dataframe": df.to_dict(orient="records"),
                    "columns": list(df.columns),
                    "shape": tuple(int(x) for x in df.shape)
                }
            else:
                raise HTTPException(
                    status_code=404,
                    detail=f"Session {session_id[:8]}... not found. Please upload your data again. The backend may have been restarted."
                )
        else:
            # Reconstruct cleaned dataframe
            df_data = cleaned_data_storage[session_id]["dataframe"]
            df = pd.DataFrame(df_data)
        
        # Get cleaned summary
        cleaned_summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        columns = list(df.columns)
        
        # Generate dashboard code with BI Agent
        try:
            agent_code_result = bi_agent.generate_dashboard_code(cleaned_summary, sample_data, columns)
        except Exception as e:
            raise HTTPException(
                status_code=500, 
                detail=f"Error generating dashboard code with BI Agent: {str(e)}. Please check your OpenAI API key and ensure you have sufficient credits."
            )
        
        # Execute the generated code to create dashboard
        dashboard = dashboard_generator.generate_dashboard(df, agent_code_result)
        
        # Check if execution failed or returned no charts
        charts = dashboard.get("charts", [])
        if not charts:
            error_msg = dashboard.get("error", "Unknown error: No charts were generated")
            print(f"Dashboard generation failed: {error_msg}")
            raise HTTPException(
                status_code=500,
                detail=f"Error executing generated dashboard code: {error_msg}"
            )
        
        # Generate insights
        try:
            charts_data = [{"type": c.get("type", "unknown"), "title": c.get("title", "Untitled")} for c in dashboard["charts"]]
            insights = bi_agent.generate_insights(cleaned_summary, charts_data)
        except Exception as e:
            # If insights generation fails, continue with empty insights
            insights = [f"Note: Could not generate insights: {str(e)}"]
        
        # Store dashboard
        dashboard_id = f"{session_id}_dashboard"
        dashboards[dashboard_id] = {
            "dashboard": dashboard,
            "insights": insights,
            "code": dashboard.get("code", "")
        }
        
        # Ensure all data is JSON serializable
        charts = dashboard.get("charts", [])
        # Clean charts to ensure serialization
        cleaned_charts = []
        for chart in charts:
            cleaned_chart = {
                "title": chart.get("title", "Untitled Chart"),
                "type": chart.get("type", "bar"),
                "figure": chart.get("figure"),  # Already cleaned in dashboard_generator
                "html": chart.get("html")
            }
            cleaned_charts.append(cleaned_chart)
        
        return {
            "dashboard_id": dashboard_id,
            "charts": cleaned_charts,
            "insights": insights if isinstance(insights, list) else [str(insights)],
            "code": str(dashboard.get("code", ""))
        }
    
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        error_trace = traceback.format_exc()
        raise HTTPException(
            status_code=500, 
            detail=f"Error generating dashboard: {str(e)}\n\nTraceback:\n{error_trace[:500]}"
        )

@app.post("/api/upload-sql")
async def upload_sql(request: Dict[str, Any]):
    """Upload data from SQL query"""
    try:
        query = request.get("query")
        connection_string = request.get("connection_string")
        
        if not query or not connection_string:
            raise HTTPException(status_code=400, detail="Query and connection_string are required")
        
        # Load data from SQL
        df = data_processor.load_sql(query, connection_string)
        
        # Generate session ID
        import uuid
        session_id = str(uuid.uuid4())
        
        # Store data
        data_storage[session_id] = {
            "dataframe": df.to_dict(orient="records"),
            "columns": list(df.columns),
            "shape": tuple(int(x) for x in df.shape)
        }
        
        # Get data summary
        summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_dict(orient="records")
        
        # Convert numpy types in sample_data to native Python types
        for record in sample_data:
            for key, value in record.items():
                if isinstance(value, (np.integer, np.int64, np.int32)):
                    record[key] = int(value)
                elif isinstance(value, (np.floating, np.float64, np.float32)):
                    record[key] = float(value)
                elif isinstance(value, np.bool_):
                    record[key] = bool(value)
                elif pd.isna(value):
                    record[key] = None
        
        return {
            "session_id": session_id,
            "summary": summary,
            "sample_data": sample_data,
            "columns": list(df.columns),
            "shape": tuple(int(x) for x in df.shape)
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error processing SQL query: {str(e)}")

@app.get("/api/dashboard/{dashboard_id}")
async def get_dashboard(dashboard_id: str):
    """Get dashboard by ID"""
    if dashboard_id not in dashboards:
        raise HTTPException(status_code=404, detail="Dashboard not found")
    
    return dashboards[dashboard_id]

@app.get("/api/data/{session_id}")
async def get_data(session_id: str, cleaned: bool = False):
    """Get data by session ID"""
    storage = cleaned_data_storage if cleaned else data_storage
    
    if session_id not in storage:
        raise HTTPException(status_code=404, detail="Data not found")
    
    return storage[session_id]

@app.get("/api/debug/sessions")
async def debug_sessions():
    """Debug endpoint to check stored sessions"""
    return {
        "original_data_sessions": list(data_storage.keys()),
        "cleaned_data_sessions": list(cleaned_data_storage.keys()),
        "cleaning_proposals": list(cleaning_proposals.keys()),
        "dashboards": list(dashboards.keys())
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

