from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
import os
import tempfile
import json
import pandas as pd
import numpy as np
from dotenv import load_dotenv

from services.data_processor import DataProcessor, convert_numpy_types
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

try:
    bi_agent = BIAgent(
        api_key=os.getenv("GEMINI_API_KEY"),
        model=os.getenv("GEMINI_MODEL", "gemini-3-flash-preview")
    )
except Exception as e:
    print(f"WARNING: Failed to initialize BIAgent: {e}")
    bi_agent = None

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

@app.post("/api/generate-dictionary")
async def generate_dictionary(request: Dict[str, Any]):
    """Generate a data dictionary for a dataset"""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        language = request.get("language", "en")
        
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
            
        df, is_multi_table = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=False)
        
        if df.empty:
            raise HTTPException(status_code=400, detail="DataFrame is empty")
            
        summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        columns = list(df.columns)
        
        dictionary = bi_agent.generate_data_dictionary(summary, sample_data, columns, language=language)
        
        return dictionary
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error generating dictionary: {str(e)}")

@app.post("/api/analyze")
async def analyze_data(request: Dict[str, Any]):
    """Analyze data and propose cleaning operations"""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")  # For multi-table sessions
        use_cleaned_data = request.get("use_cleaned_data", False)  # Whether to analyze cleaned data
        user_request = request.get("user_request", "")  # Custom user request
        data_dictionary = request.get("data_dictionary")  # Optional user-confirmed metadata
        language = request.get("language", "en")
        
        if not session_id or session_id not in data_storage:
            raise HTTPException(status_code=404, detail="Session not found")
        
        session_data = data_storage[session_id]
        is_multi_table = session_data.get("is_multi_table", False)
        
        # Determine which data source to use (original or cleaned)
        if use_cleaned_data:
            # Use cleaned data if available
            cleaned_key = f"{session_id}_{table_name}" if is_multi_table else session_id
            
            if cleaned_key not in cleaned_data_storage:
                raise HTTPException(status_code=404, detail="Cleaned data not found. Please apply cleaning operations first.")
            
            cleaned_data = cleaned_data_storage[cleaned_key]
            df_data = cleaned_data["dataframe"]
        else:
            # Use original data
            # Handle multi-table sessions
            if is_multi_table:
                if not table_name:
                    raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")
                
                # Check if it's a joined table
                if table_name == "joined_table":
                    joined_table_data = session_data.get("joined_table")
                    if not joined_table_data:
                        raise HTTPException(status_code=404, detail="Joined table not found. Please create a join first.")
                    df_data = joined_table_data["dataframe"]
                else:
                    tables_storage = session_data.get("tables", {})
                    table_id = f"{session_id}_{table_name}"
                    
                    if table_id not in tables_storage:
                        raise HTTPException(status_code=404, detail=f"Table '{table_name}' not found in session")
                    
                    table_data = tables_storage[table_id]
                    df_data = table_data["dataframe"]
            else:
                # Single table session
                df_data = session_data["dataframe"]
        
        # Reconstruct dataframe
        try:
            df = pd.DataFrame(df_data)
        except Exception as e:
            print(f"ERROR: Failed to reconstruct DataFrame: {str(e)}")
            print(f"DEBUG: df_data type: {type(df_data)}, length: {len(df_data) if isinstance(df_data, list) else 'N/A'}")
            raise HTTPException(status_code=500, detail=f"Error reconstructing DataFrame: {str(e)}")
        
        if df.empty:
            raise HTTPException(status_code=400, detail="DataFrame is empty")
        
        print(f"DEBUG: DataFrame shape: {df.shape}, columns: {list(df.columns)[:10]}")
        print(f"DEBUG: Analyzing {'cleaned' if use_cleaned_data else 'original'} data")
        
        # Get summary
        try:
            summary = data_processor.get_data_summary(df)
        except Exception as e:
            print(f"ERROR: Failed to get data summary: {str(e)}")
            import traceback
            print(traceback.format_exc())
            raise HTTPException(status_code=500, detail=f"Error getting data summary: {str(e)}")
        
        sample_data = df.head(5).to_string()
        
        # Analyze with BI Agent (pass user_request and is_cleaned_data flag if provided)
        try:
            analysis = bi_agent.analyze_data(summary, sample_data, user_request=user_request, is_cleaned_data=use_cleaned_data, data_dictionary=data_dictionary, language=language)
        except Exception as e:
            print(f"ERROR: BI Agent analysis failed: {str(e)}")
            import traceback
            print(traceback.format_exc())
            raise HTTPException(status_code=500, detail=f"Error in BI Agent analysis: {str(e)}")
        
        # Store proposal with table identifier
        proposal_key = f"{session_id}_{table_name}" if is_multi_table else session_id
        cleaning_proposals[proposal_key] = analysis
        
        return {
            "session_id": session_id,
            "table_name": table_name if is_multi_table else None,
            "proposal": analysis,
            "is_cleaned_data": use_cleaned_data
        }
    
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        error_trace = traceback.format_exc()
        print(f"ERROR in analyze_data endpoint: {str(e)}")
        print(f"Traceback: {error_trace}")
        raise HTTPException(status_code=500, detail=f"Error analyzing data: {str(e)}")

@app.post("/api/apply-cleaning")
async def apply_cleaning(request: Dict[str, Any]):
    """Apply cleaning operations to data"""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")  # For multi-table sessions
        operations = request.get("operations", [])
        
        if not session_id or session_id not in data_storage:
            raise HTTPException(status_code=404, detail="Session not found")
        
        session_data = data_storage[session_id]
        is_multi_table = session_data.get("is_multi_table", False)
        
        # Check if cleaned data exists - if so, use it as the base for further cleaning (iterative cleaning)
        cleaned_key = f"{session_id}_{table_name}" if is_multi_table else session_id
        use_existing_cleaned = cleaned_key in cleaned_data_storage
        
        if use_existing_cleaned:
            # Use existing cleaned data as the base for further cleaning
            cleaned_data = cleaned_data_storage[cleaned_key]
            df_data = cleaned_data["dataframe"]
            print(f"DEBUG: Using existing cleaned data as base for further cleaning")
        else:
            # Use original data as base
            # Handle multi-table sessions
            if is_multi_table:
                if not table_name:
                    raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")
                
                # Check if it's a joined table
                if table_name == "joined_table":
                    joined_table_data = session_data.get("joined_table")
                    if not joined_table_data:
                        raise HTTPException(status_code=404, detail="Joined table not found. Please create a join first.")
                    df_data = joined_table_data["dataframe"]
                else:
                    tables_storage = session_data.get("tables", {})
                    table_id = f"{session_id}_{table_name}"
                    
                    if table_id not in tables_storage:
                        raise HTTPException(status_code=404, detail=f"Table '{table_name}' not found in session")
                    
                    table_data = tables_storage[table_id]
                    df_data = table_data["dataframe"]
            else:
                # Single table session
                df_data = session_data["dataframe"]
        
        # Reconstruct dataframe
        df = pd.DataFrame(df_data)
        
        # Apply cleaning operations
        cleaned_df = data_processor.apply_cleaning_operations(df, operations)
        
        # Store cleaned data with table identifier
        cleaned_key = f"{session_id}_{table_name}" if is_multi_table else session_id
        cleaned_data_storage[cleaned_key] = {
            "dataframe": cleaned_df.to_dict(orient="records"),
            "columns": list(cleaned_df.columns),
            "shape": tuple(int(x) for x in cleaned_df.shape)  # Convert to Python ints
        }
        
        # Get cleaned summary
        cleaned_summary = data_processor.get_data_summary(cleaned_df)
        
        return {
            "session_id": session_id,
            "table_name": table_name if is_multi_table else None,
            "summary": cleaned_summary,
            "shape": tuple(int(x) for x in cleaned_df.shape),  # Convert to Python ints
            "columns": list(cleaned_df.columns)
        }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error applying cleaning: {str(e)}")


def _get_df_from_session(session_id: str, table_name: Optional[str], data_storage: dict, cleaned_data_storage: dict, use_cleaned: bool = False):
    """Load dataframe from session (single or multi-table). Returns (df, is_multi_table)."""
    if session_id not in data_storage:
        raise HTTPException(status_code=404, detail="Session not found")
    session_data = data_storage[session_id]
    is_multi_table = session_data.get("is_multi_table", False)
    if is_multi_table and table_name:
        cleaned_key = f"{session_id}_{table_name}"
        if use_cleaned and cleaned_key in cleaned_data_storage:
            df_data = cleaned_data_storage[cleaned_key]["dataframe"]
        else:
            if table_name == "joined_table":
                joined = session_data.get("joined_table")
                if not joined:
                    raise HTTPException(status_code=404, detail="Joined table not found")
                df_data = joined["dataframe"]
            else:
                table_id = f"{session_id}_{table_name}"
                tables = session_data.get("tables", {})
                if table_id not in tables:
                    raise HTTPException(status_code=404, detail=f"Table '{table_name}' not found")
                df_data = tables[table_id]["dataframe"]
    else:
        if use_cleaned and session_id in cleaned_data_storage:
            df_data = cleaned_data_storage[session_id]["dataframe"]
        else:
            df_data = session_data["dataframe"]
    return pd.DataFrame(df_data), is_multi_table


@app.post("/api/data-quality")
async def get_data_quality(request: Dict[str, Any]):
    """Get data quality summary (for cards) and AI-generated visualizations via generated code."""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        data_dictionary = request.get("data_dictionary")
        language = request.get("language", "en")

        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
        session_data = data_storage.get(session_id, {})
        if session_data.get("is_multi_table") and not table_name:
            raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")

        df, is_multi_table = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=False)
        if df.empty:
            raise HTTPException(status_code=400, detail="No data available")

        summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        columns = list(df.columns)

        agent_config_result = bi_agent.generate_data_quality_code(summary, sample_data, columns, data_dictionary=data_dictionary, language=language)
        processed_result = dashboard_generator.process_dashboard_config(df, agent_config_result)
        charts = processed_result.get("charts", [])
        
        if not charts and processed_result.get("error"):
            raise HTTPException(status_code=500, detail=processed_result.get("error", "No data quality charts could be generated"))

        return {
            "summary": summary,
            "charts": charts,
        }
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        raise HTTPException(status_code=500, detail=f"Error generating data quality visuals: {str(e)}\n{traceback.format_exc()[:300]}")

@app.post("/api/data-meta")
async def get_data_meta(request: Dict[str, Any]):
    """Get metadata for a specific table (columns and types) for the modeling view."""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")

        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
        
        # Reuse existing helper to locate the dataframe
        df, _ = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=False)
        
        if df.empty:
            raise HTTPException(status_code=404, detail=f"Data not found for session {session_id} table {table_name}")

        # Calculate memory usage
        memory_usage = df.memory_usage(deep=True).sum()
        memory_mb = round(memory_usage / (1024 * 1024), 2)
        
        return {
            "columns": list(df.columns),
            "dtypes": {col: str(dtype) for col, dtype in df.dtypes.items()},
            "shape": df.shape,
            "row_count": df.shape[0],
            "column_count": df.shape[1],
            "memory_mb": memory_mb
        }
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        print(f"Error getting data meta: {str(e)}")
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error getting data metadata: {str(e)}")


@app.post("/api/generate-dashboard")
async def generate_dashboard(request: Dict[str, Any]):
    """Generate dashboard from cleaned data"""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")  # For multi-table sessions
        data_dictionary = request.get("data_dictionary")
        user_request = request.get("user_request", "")
        language = request.get("language", "en")
        
        if not session_id:
            raise HTTPException(status_code=400, detail="Session ID is required")
        
        # Check if this is a multi-table session
        session_data = data_storage.get(session_id, {})
        is_multi_table = session_data.get("is_multi_table", False)
        
        if is_multi_table:
            if not table_name:
                raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")
            cleaned_key = f"{session_id}_{table_name}"
        else:
            cleaned_key = session_id
        
        # Check if we have cleaned data, if not, try to use original data as fallback
        if cleaned_key not in cleaned_data_storage:
            # Check if we have original data but not cleaned data
            if is_multi_table:
                # Check if it's a joined table
                if table_name == "joined_table":
                    joined_table_data = session_data.get("joined_table")
                    if joined_table_data:
                        df_data = joined_table_data["dataframe"]
                        df = pd.DataFrame(df_data)
                        # Store it as cleaned data for consistency
                        cleaned_data_storage[cleaned_key] = {
                            "dataframe": df.to_dict(orient="records"),
                            "columns": list(df.columns),
                            "shape": tuple(int(x) for x in df.shape)
                        }
                    else:
                        raise HTTPException(status_code=404, detail="Joined table not found. Please create a join first.")
                else:
                    tables_storage = session_data.get("tables", {})
                    table_id = f"{session_id}_{table_name}"
                    if table_id in tables_storage:
                        table_data = tables_storage[table_id]
                        df_data = table_data["dataframe"]
                        df = pd.DataFrame(df_data)
                        # Store it as cleaned data for consistency
                        cleaned_data_storage[cleaned_key] = {
                            "dataframe": df.to_dict(orient="records"),
                            "columns": list(df.columns),
                            "shape": tuple(int(x) for x in df.shape)
                        }
                    else:
                        raise HTTPException(status_code=404, detail=f"Table '{table_name}' not found")
            elif session_id in data_storage:
                # Use original data as fallback (user might have skipped cleaning)
                df_data = data_storage[session_id]["dataframe"]
                df = pd.DataFrame(df_data)
                # Store it as cleaned data for consistency
                cleaned_data_storage[cleaned_key] = {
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
            df_data = cleaned_data_storage[cleaned_key]["dataframe"]
            df = pd.DataFrame(df_data)
        
        # Get cleaned summary
        cleaned_summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        columns = list(df.columns)
        
        # Generate dashboard code with BI Agent
        try:
            agent_code_result = bi_agent.generate_dashboard_code(cleaned_summary, sample_data, columns, data_dictionary=data_dictionary, user_request=user_request, language=language)
        except Exception as e:
            raise HTTPException(
                status_code=500, 
                detail=f"Error generating dashboard code with BI Agent: {str(e)}. Please check your OpenAI API key and ensure you have sufficient credits."
            )
        
        # Execute the generated code to create dashboard data
        dashboard_data = dashboard_generator.generate_dashboard(df, agent_code_result)
        
        # Check if execution failed or returned no charts
        charts = dashboard_data.get("charts", [])
        if not charts:
            error_msg = dashboard_data.get("error", "Unknown error: No charts were generated")
            print(f"Dashboard generation failed: {error_msg}")
            raise HTTPException(
                status_code=500,
                detail=f"Error executing generated dashboard code: {error_msg}"
            )
        
        # Generate insights
        try:
            # Create simplified chart metadata for insights generation
            charts_meta = [{"type": c.get("type", "unknown"), "title": c.get("title", "Untitled"), "description": c.get("description", "")} for c in charts]
            insights = bi_agent.generate_insights(cleaned_summary, charts_meta, language=language)
        except Exception as e:
            # If insights generation fails, continue with empty insights
            print(f"Warning: Insights generation failed: {str(e)}")
            insights = [f"Note: Could not generate insights: {str(e)}"]
        
        # Store dashboard with table identifier
        dashboard_id = f"{cleaned_key}_dashboard"
        dashboards[dashboard_id] = {
            "dashboard": dashboard_data,
            "insights": insights,
            "code": dashboard_data.get("code", "")
        }
        
        return {
            "dashboard_id": dashboard_id,
            "session_id": session_id,
            "table_name": table_name if is_multi_table else None,
            "charts": charts,
            "insights": insights if isinstance(insights, list) else [str(insights)],
            "code": str(dashboard_data.get("code", ""))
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


@app.post("/api/add-dashboard-charts")
async def add_dashboard_charts(request: Dict[str, Any]):
    """Generate additional charts for the current dashboard (append to existing)."""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        existing_chart_titles = request.get("existing_chart_titles") or []
        data_dictionary = request.get("data_dictionary")
        language = request.get("language", "en")

        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")

        session_data = data_storage.get(session_id, {})
        is_multi_table = session_data.get("is_multi_table", False)
        cleaned_key = f"{session_id}_{table_name}" if is_multi_table else session_id

        if cleaned_key not in cleaned_data_storage:
            if session_id not in data_storage:
                raise HTTPException(status_code=404, detail="Session or cleaned data not found.")
            df_data = data_storage[session_id]["dataframe"]
            df = pd.DataFrame(df_data)
        else:
            df_data = cleaned_data_storage[cleaned_key]["dataframe"]
            df = pd.DataFrame(df_data)

        cleaned_summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        columns = list(df.columns)

        agent_config = bi_agent.generate_more_dashboard_code(
            cleaned_summary, sample_data, columns, existing_chart_titles, data_dictionary=data_dictionary, language=language
        )
        result = dashboard_generator.process_dashboard_config(df, agent_config)

        new_charts = result.get("charts", [])
        if not new_charts:
            error_msg = result.get("error", "No additional charts were generated.")
            raise HTTPException(status_code=500, detail=error_msg)

        # Ensure consistent format for frontend
        cleaned_new_charts = []
        for chart in new_charts:
            cleaned_new_charts.append({
                "id": chart.get("id"),
                "title": chart.get("title", "Untitled Chart"),
                "type": chart.get("type", "bar"),
                "description": chart.get("description", ""),
                "config": chart.get("config", {}),
                "data": chart.get("data", [])
            })

        return {"charts": cleaned_new_charts}
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        raise HTTPException(
            status_code=500,
            detail=f"Error adding dashboard charts: {str(e)}\n\n{traceback.format_exc()[:500]}",
        )


@app.post("/api/chart-action")
async def chart_action(request: Dict[str, Any]):
    """Regenerate, fix, verify, or customize a single chart. Returns the new chart to replace at chart_index."""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        chart_index = request.get("chart_index", 0)
        action = request.get("action", "regenerate")  # regenerate | fix | verify | custom
        user_request = request.get("user_request", "")
        data_dictionary = request.get("data_dictionary")
        language = request.get("language", "en")

        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")

        session_data = data_storage.get(session_id, {})
        is_multi_table = session_data.get("is_multi_table", False)
        cleaned_key = f"{session_id}_{table_name}" if is_multi_table else session_id

        if cleaned_key not in cleaned_data_storage:
            if session_id not in data_storage:
                raise HTTPException(status_code=404, detail="Session or cleaned data not found.")
            if is_multi_table and table_name:
                if table_name == "joined_table":
                    j = session_data.get("joined_table")
                    if not j:
                        raise HTTPException(status_code=404, detail="Joined table not found.")
                    df_data = j["dataframe"]
                else:
                    tables_storage = session_data.get("tables", {})
                    table_id = f"{session_id}_{table_name}"
                    if table_id not in tables_storage:
                        raise HTTPException(status_code=404, detail=f"Table '{table_name}' not found")
                    df_data = tables_storage[table_id]["dataframe"]
            else:
                df_data = session_data["dataframe"]
            df = pd.DataFrame(df_data)
        else:
            df_data = cleaned_data_storage[cleaned_key]["dataframe"]
            df = pd.DataFrame(df_data)

        cleaned_summary = data_processor.get_data_summary(df)
        sample_data = df.head(5).to_string()
        columns = list(df.columns)

        # Get current chart context from stored dashboard if available
        dashboard_id = f"{cleaned_key}_dashboard"
        chart_title = "Chart"
        chart_type = "bar"
        if dashboard_id in dashboards:
            charts = dashboards[dashboard_id].get("dashboard", {}).get("charts", [])
            if 0 <= chart_index < len(charts):
                chart_title = charts[chart_index].get("title", "Chart")
                chart_type = charts[chart_index].get("type", "bar")

        chart_config = bi_agent.generate_single_chart_code(
            cleaned_summary, sample_data, columns,
            chart_title, chart_type, action, user_request, data_dictionary=data_dictionary, language=language
        )
        
        # Execute data_code to get actual data
        wrapped_config = {"charts": [chart_config]}
        result = dashboard_generator.process_dashboard_config(df, wrapped_config)
        processed_charts = result.get("charts", [])
        
        if not processed_charts:
            raise HTTPException(status_code=500, detail="Failed to process updated chart")
            
        return {"chart": processed_charts[0]}
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        raise HTTPException(
            status_code=500,
            detail=f"Chart action failed: {str(e)}\n\n{traceback.format_exc()[:500]}"
        )


@app.post("/api/generate-report")
async def generate_report(request: Dict[str, Any]):
    """Generate report sections (analysis, insights, explanation) for each chart. Accepts charts metadata from frontend."""
    try:
        charts_metadata = request.get("charts", [])
        if not charts_metadata:
            # Fallback: get dashboard from backend store if session_id provided
            session_id = request.get("session_id")
            table_name = request.get("table_name")
            language = request.get("language", "en")
            if session_id:
                session_data = data_storage.get(session_id, {})
                is_multi_table = session_data.get("is_multi_table", False)
                cleaned_key = f"{session_id}_{table_name}" if is_multi_table else session_id
                dashboard_id = f"{cleaned_key}_dashboard"
                if dashboard_id in dashboards:
                    charts = dashboards[dashboard_id].get("dashboard", {}).get("charts", [])
                    charts_metadata = [{"title": c.get("title", "Chart"), "type": c.get("type", "bar")} for c in charts]
            if not charts_metadata:
                raise HTTPException(status_code=400, detail="No charts provided and no dashboard found.")
        language = request.get("language", "en")
        sections = bi_agent.generate_report_sections(charts_metadata, language=language)
        return sections
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        raise HTTPException(
            status_code=500,
            detail=f"Report generation failed: {str(e)}\n\n{traceback.format_exc()[:500]}"
        )


@app.post("/api/test-sql-connection")
async def test_sql_connection(request: Dict[str, Any]):
    """Test SQL database connection"""
    try:
        connection_string = request.get("connection_string")
        db_type = request.get("db_type", "postgresql")
        if not connection_string:
            raise HTTPException(status_code=400, detail="connection_string is required")
        
        is_connected, error_message = data_processor.test_connection(connection_string, db_type)
        if is_connected:
            return {"connected": True, "error": None}
        else:
            return {"connected": False, "error": error_message}
    except Exception as e:
        return {"connected": False, "error": f"Unexpected error: {str(e)}"}

@app.post("/api/list-databases")
async def list_databases(request: Dict[str, Any]):
    """List available databases"""
    try:
        connection_string = request.get("connection_string")
        db_type = request.get("db_type", "postgresql")
        
        if not connection_string:
            raise HTTPException(status_code=400, detail="connection_string is required")
        
        databases = data_processor.list_databases(connection_string, db_type)
        return {"databases": databases}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error listing databases: {str(e)}")

@app.post("/api/list-tables")
async def list_tables(request: Dict[str, Any]):
    """List tables in a database"""
    try:
        connection_string = request.get("connection_string")
        database = request.get("database")
        db_type = request.get("db_type", "postgresql")
        
        if not connection_string or not database:
            raise HTTPException(status_code=400, detail="connection_string and database are required")
        
        tables = data_processor.list_tables(connection_string, database, db_type)
        return {"tables": tables}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error listing tables: {str(e)}")

@app.post("/api/get-table-schema")
async def get_table_schema(request: Dict[str, Any]):
    """Get schema (columns and types) for a table"""
    try:
        connection_string = request.get("connection_string")
        database = request.get("database")
        table_name = request.get("table_name")
        db_type = request.get("db_type", "postgresql")
        
        if not connection_string or not database or not table_name:
            raise HTTPException(status_code=400, detail="connection_string, database, and table_name are required")
        
        schema = data_processor.get_table_schema(connection_string, database, table_name, db_type)
        return {"schema": schema}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error getting table schema: {str(e)}")

@app.post("/api/auto-model")
async def auto_model(request: Dict[str, Any]):
    """Automatically suggest table joins using BI Agent."""
    try:
        session_id = request.get("session_id")
        table_names = request.get("table_names")

        if not session_id or not table_names:
            raise HTTPException(status_code=400, detail="session_id and table_names are required")
        
        # Get schemas for all tables
        schemas = {}
        for table in table_names:
            try:
                df, _ = _get_df_from_session(session_id, table, data_storage, cleaned_data_storage, use_cleaned=False)
                if not df.empty:
                     schemas[table] = {col: str(dtype) for col, dtype in df.dtypes.items()}
            except Exception as e:
                print(f"Warning: Could not load schema for {table}: {e}")

        if not schemas:
             raise HTTPException(status_code=400, detail="Could not load schemas for provided tables")

        # 1. Generate Relationships (with cardinality)
        relationships = bi_agent.generate_modeling_code(schemas)

        # 2. Suggest Star Schema (Fact/Dim tables)
        schema_suggestion = bi_agent.suggest_star_schema(schemas, relationships)
        
        return {
            "joins": relationships,
            "schema_suggestion": schema_suggestion
        }

    except Exception as e:
        import traceback
        print(f"Error in auto-model: {str(e)}")
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error generating model: {str(e)}")

@app.post("/api/save-model")
async def save_model(request: Dict[str, Any]):
    """Save the logical data model (relationships and schema roles) without joining."""
    try:
        session_id = request.get("session_id")
        model_config = request.get("model_config") # Expected: { edges: [], nodes: [] } or similar

        if not session_id or not model_config:
            raise HTTPException(status_code=400, detail="session_id and model_config are required")

        if session_id not in data_storage:
             print(f"Warning: session_id {session_id} not found in data_storage. Creating new session.")
             data_storage[session_id] = {}

        # Store the model schema
        data_storage[session_id]["model_schema"] = model_config
        data_storage[session_id]["is_multi_table"] = True # Ensure multi-table flag is set
        
        return {"status": "success", "message": "Data model saved successfully"}
    except Exception as e:
        import traceback
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Failed to save model: {str(e)}")

@app.post("/api/suggest-tcd")
async def suggest_tcd(request: Dict[str, Any]):
    """Suggest Pivot Tables (TCDs) based on data"""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        use_cleaned_data = request.get("use_cleaned_data", True)
        
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
            
        df, _ = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=use_cleaned_data)
        
        if df.empty:
            raise HTTPException(status_code=400, detail="No data available")
            
        summary = data_processor.get_data_summary(df)
        columns = list(df.columns)
        
        suggestions = bi_agent.suggest_tcd(summary, columns)
        return {"suggestions": suggestions}
    except Exception as e:
        import traceback
        print(f"Error suggesting TCD: {str(e)}")
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error suggesting TCD: {str(e)}")

@app.post("/api/generate-tcd")
async def generate_tcd(request: Dict[str, Any]):
    """Generate Pivot Tables (TCDs) based on configs"""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        configs = request.get("configs", [])
        use_cleaned_data = request.get("use_cleaned_data", True)
        
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
            
        df, _ = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=use_cleaned_data)
        
        if df.empty:
            raise HTTPException(status_code=400, detail="No data available")
        
        results = []
        for config in configs:
            try:
                rows = config.get("rows", [])
                cols = config.get("columns", [])
                values = config.get("values", [])
                aggfunc = config.get("aggfunc", "sum")
                name = config.get("name", "Generated TCD")
                
                if not rows and not cols:
                    continue  # Needs at least one grouping dimension
                if not values:
                    # Give a dummy column to count
                    values = [df.columns[0]]
                    aggfunc = "count"
                
                # Perform pivot
                pivot_df = pd.pivot_table(
                    df, 
                    values=values, 
                    index=rows if rows else None, 
                    columns=cols if cols else None, 
                    aggfunc=aggfunc,
                    fill_value=0
                )
                
                # Flatten MultiIndex if necessary, keep it simple for frontend
                if isinstance(pivot_df.index, pd.MultiIndex):
                    pivot_df = pivot_df.reset_index()
                else:
                    if pivot_df.index.name or pivot_df.index.names[0]:
                        pivot_df = pivot_df.reset_index()
                
                if isinstance(pivot_df.columns, pd.MultiIndex):
                    pivot_df.columns = ['_'.join(map(str, col)).strip('_') for col in pivot_df.columns.values]
                
                # Convert to dict
                result_data = pivot_df.head(100).to_dict(orient="records") # limit rows for UI preview
                result_data = convert_numpy_types(result_data)
                
                results.append({
                    "name": name,
                    "columns": list(pivot_df.columns),
                    "data": result_data,
                    "config": config
                })
            except Exception as e:
                print(f"Failed to generate one TCD ({config.get('name')}): {e}")
                results.append({
                    "name": config.get("name", "Generated TCD"),
                    "error": str(e)
                })
        
        return {"tcds": results}
    except Exception as e:
        import traceback
        print(f"Error generating TCD: {str(e)}")
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error generating TCD: {str(e)}")

@app.post("/api/join-tables")
async def join_tables(request: Dict[str, Any]):
    """Join multiple tables and store the result or preview it"""
    try:
        session_id = request.get("session_id")
        join_config = request.get("join_config")  # List of join operations
        preview = request.get("preview", False)
        output_table_name = request.get("output_table_name", "joined_table")
        
        if not session_id or session_id not in data_storage:
            raise HTTPException(status_code=404, detail="Session not found")
        
        session_data = data_storage[session_id]
        if not session_data.get("is_multi_table", False):
            raise HTTPException(status_code=400, detail="Join operations are only available for multi-table sessions")
        
        # Get the tables
        tables_storage = session_data.get("tables", {})
        table_names = session_data.get("table_names", [])
        
        if not table_names or len(table_names) < 2:
            raise HTTPException(status_code=400, detail="At least 2 tables are required for joining")
        
        # Perform joins
        result_df = data_processor.join_tables(tables_storage, table_names, join_config, session_id)
        
        # Convert NaN/Inf to None for JSON serialization
        result_df = result_df.replace({np.nan: None})
        
        if preview:
            # For preview, just return the head
            preview_data = result_df.head(5).to_dict(orient="records")
            preview_data = convert_numpy_types(preview_data)
            return {
                "preview": True,
                "sample_data": preview_data,
                "columns": list(result_df.columns),
                "shape": tuple(int(x) for x in result_df.shape)
            }
        
        # Store the joined result as a new "virtual" table
        joined_table_id = f"{session_id}_{output_table_name}"
        data_storage[session_id]["joined_table"] = {
            "table_name": output_table_name,
            "dataframe": result_df.to_dict(orient="records"),
            "columns": list(result_df.columns),
            "shape": tuple(int(x) for x in result_df.shape)
        }
        
        # Get summary
        summary = data_processor.get_data_summary(result_df)
        sample_data = result_df.head(5).to_dict(orient="records")
        sample_data = convert_numpy_types(sample_data)
        
        return {
            "session_id": session_id,
            "table_name": output_table_name,
            "summary": summary,
            "sample_data": sample_data,
            "columns": list(result_df.columns),
            "shape": tuple(int(x) for x in result_df.shape)
        }
    except Exception as e:
        import traceback
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error joining tables: {str(e)}")
        
        # Convert numpy types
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
            "columns": list(result_df.columns),
            "shape": tuple(int(x) for x in result_df.shape),
            "is_joined": True
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error joining tables: {str(e)}")

@app.post("/api/upload-sql")
async def upload_sql(request: Dict[str, Any]):
    """Upload data from SQL query or multiple tables"""
    try:
        query = request.get("query")
        connection_string = request.get("connection_string")
        database = request.get("database")
        tables = request.get("tables", [])  # List of table names
        db_type = request.get("db_type", "postgresql")
        
        # If tables are provided, load from tables instead of query
        if tables and database:
            # Load multiple tables - keep them separate
            tables_data = data_processor.load_tables(connection_string, database, tables, db_type)
            
            if not tables_data:
                raise HTTPException(status_code=400, detail="No tables were loaded")
            
            # Store each table separately with a unique identifier
            import uuid
            session_id = str(uuid.uuid4())
            
            # Store tables in a nested structure
            tables_storage = {}
            for table_name, df_table in tables_data.items():
                table_id = f"{session_id}_{table_name}"
                tables_storage[table_id] = {
                    "table_name": table_name,
                    "dataframe": df_table.to_dict(orient="records"),
                    "columns": list(df_table.columns),
                    "shape": tuple(int(x) for x in df_table.shape)
                }
            
            # Store the session with table references
            data_storage[session_id] = {
                "tables": tables_storage,
                "table_names": list(tables_data.keys()),
                "is_multi_table": True
            }
            
            # Return summary for all tables
            tables_summary = {}
            for table_name, df_table in tables_data.items():
                summary = data_processor.get_data_summary(df_table)
                sample_data = df_table.head(5).to_dict(orient="records")
                
                # Convert numpy types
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
                
                tables_summary[table_name] = {
                    "summary": summary,
                    "sample_data": sample_data,
                    "columns": list(df_table.columns),
                    "shape": tuple(int(x) for x in df_table.shape)
                }
            
            return {
                "session_id": session_id,
                "tables": tables_summary,
                "table_names": list(tables_data.keys()),
                "is_multi_table": True
            }
        elif query and connection_string:
            # Load from SQL query (original behavior)
            df = data_processor.load_sql(query, connection_string)
            
            # Generate session ID
            import uuid
            session_id = str(uuid.uuid4())
            
            # Store data as single table
            data_storage[session_id] = {
                "dataframe": df.to_dict(orient="records"),
                "columns": list(df.columns),
                "shape": tuple(int(x) for x in df.shape),
                "is_multi_table": False
            }
        else:
            raise HTTPException(status_code=400, detail="Either query or (tables and database) must be provided")
        
        # For single table (SQL query), continue with original logic
        if query and connection_string:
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
                "shape": tuple(int(x) for x in df.shape),
                "is_multi_table": False
            }
    
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error processing SQL query: {str(e)}")

@app.get("/api/dashboard/{dashboard_id}")
async def get_dashboard(dashboard_id: str):
    """Get dashboard by ID"""
    if dashboard_id not in dashboards:
        raise HTTPException(status_code=404, detail="Dashboard not found")
    
    return dashboards[dashboard_id]

@app.post("/api/data-meta")
async def get_data_meta(request: Dict[str, Any]):
    """Return row count, column count, and estimated RAM (MB) for the session data (for load-all confirmation)."""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
        session_data = data_storage.get(session_id, {})
        if session_data.get("is_multi_table") and not table_name:
            raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")
        df, _ = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=False)
        row_count = len(df)
        column_count = len(df.columns)
        memory_bytes = int(df.memory_usage(deep=True).sum())
        memory_mb = round(memory_bytes / (1024 * 1024), 2)
        return {"row_count": row_count, "column_count": column_count, "memory_mb": memory_mb}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/full-data")
async def get_full_data(request: Dict[str, Any]):
    """Return full dataset as list of records (for load-all in frontend). Use with caution for large data."""
    try:
        session_id = request.get("session_id")
        table_name = request.get("table_name")
        print(f"DEBUG: get_full_data called for session {session_id}, table {table_name}")
        
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id is required")
        session_data = data_storage.get(session_id, {})
        if session_data.get("is_multi_table") and not table_name:
            raise HTTPException(status_code=400, detail="table_name is required for multi-table sessions")

        df, is_multi = _get_df_from_session(session_id, table_name, data_storage, cleaned_data_storage, use_cleaned=False)
        print(f"DEBUG: Retreived dataframe with shape {df.shape}")
        
        records = df.to_dict(orient="records")
        print(f"DEBUG: Converted to {len(records)} records")
        
        records = convert_numpy_types(records)
        print(f"DEBUG: Converted numpy types")
        return {"rows": records, "columns": list(df.columns)}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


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

# Mount static files
# Ensure the directory exists to avoid errors on startup if build artifacts aren't present yet
try:
    if not os.path.exists("static"):
        os.makedirs("static")
except OSError:
    pass  # Read-only filesystem (e.g., Vercel)
    
# Mount the assets folder explicitly to handle static assets
# Check if static/assets exists first
if os.path.exists("static/assets"):
    app.mount("/assets", StaticFiles(directory="static/assets"), name="static")

# Catch-all route to serve React app (index.html)
@app.get("/{full_path:path}")
async def serve_react_app(full_path: str):
    # API routes are already handled by specific routes above
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found")
            
    # Check if a specific file exists in static (e.g. favicon.ico, robot.txt)
    static_file_path = f"static/{full_path}"
    if os.path.exists(static_file_path) and os.path.isfile(static_file_path):
        return FileResponse(static_file_path)
            
    # Otherwise return index.html for SPA routing
    # This handles all frontend routes like /dashboard, /upload, etc.
    if os.path.exists("static/index.html"):
        return FileResponse("static/index.html")
        
    return JSONResponse(content={"error": "Frontend not found. Please build the React app."}, status_code=404)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

