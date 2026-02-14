import math
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
import traceback
import json

def _sanitize_float(x: float) -> Optional[float]:
    """Convert float to JSON-compliant value (replace nan/inf with None)."""
    if isinstance(x, (float, np.floating)):
        if math.isnan(x) or math.isinf(x):
            return None
    return x

def sanitize_data(data: Any) -> Any:
    """Recursively sanitize data for JSON serialization"""
    if isinstance(data, (np.integer, np.int64, np.int32, np.int16, np.int8)):
        return int(data)
    elif isinstance(data, (np.floating, np.float64, np.float32, np.float16)):
        return _sanitize_float(float(data))
    elif isinstance(data, float):
        return _sanitize_float(data)
    elif isinstance(data, np.bool_):
        return bool(data)
    elif isinstance(data, pd.Timestamp):
        return data.isoformat()
    elif isinstance(data, np.ndarray):
        return sanitize_data(data.tolist())
    elif isinstance(data, dict):
        return {k: sanitize_data(v) for k, v in data.items()}
    elif isinstance(data, (list, tuple)):
        return [sanitize_data(item) for item in data]
    elif pd.isna(data):
        return None
    return data

class DashboardGenerator:
    """Executes BI Agent generated code snippets to create dashboard data"""
    
    @staticmethod
    def process_dashboard_config(df: pd.DataFrame, dashboard_config: Dict[str, Any]) -> Dict[str, Any]:
        """Process the dashboard configuration and execute data code for each chart"""
        
        # Handle case where LLM returns a list of charts directly
        if isinstance(dashboard_config, list):
            charts = dashboard_config
        else:
            charts = dashboard_config.get("charts", [])
        processed_charts = []
        
        exec_globals = {
            'pd': pd,
            'np': np,
            'df': df,
            'json': json,
            'px': None, # Deferred import or import here
            'go': None
        }
        # Import plotly dynamically to avoid overhead if not used? 
        # Actually better to just import at top of file or here.
        import plotly.express as px
        import plotly.graph_objects as go
        exec_globals['px'] = px
        exec_globals['go'] = go
        
        for chart in charts:
            try:
                # Basic validation
                if not isinstance(chart, dict):
                    continue
                    
                chart_id = chart.get("id", str(len(processed_charts)))
                title = chart.get("title", "Untitled")
                data_code = chart.get("data_code", "")
                
                if not data_code:
                    print(f"Warning: Chart {title} has no data_code")
                    continue
                    
                # Execute the data transformation code
                exec_locals = {}
                try:
                    exec(data_code, exec_globals, exec_locals)
                    
                    if 'chart_data' not in exec_locals:
                        print(f"Warning: Chart {title} code did not define 'chart_data'")
                        continue
                        
                    raw_data = exec_locals['chart_data']
                    
                    # Sanitize data for JSON
                    clean_data = sanitize_data(raw_data)
                    
                    # Create processed chart object
                    processed_chart = {
                        "id": chart_id,
                        "title": title,
                        "type": chart.get("type", "bar"),
                        "description": chart.get("description", ""),
                        "config": chart.get("config", {}),
                        "data": clean_data
                    }
                    
                    processed_charts.append(processed_chart)
                    print(f"Successfully processed chart: {title}")
                    
                except Exception as e:
                    print(f"Error executing code for chart {title}: {str(e)}")
                    print(f"Code was: {data_code}")
                    continue
                    
            except Exception as e:
                print(f"Error processing chart object: {str(e)}")
                continue
                
        return {
            "charts": processed_charts,
            "columns": dashboard_config.get("columns", []),
            "summary": dashboard_config.get("summary", {})
        }

    @staticmethod
    def generate_dashboard(df: pd.DataFrame, agent_result: Dict[str, Any]) -> Dict[str, Any]:
        """Main entry point compatible with existing API structure"""
        return DashboardGenerator.process_dashboard_config(df, agent_result)

    @staticmethod
    def execute_dashboard_code(df: pd.DataFrame, code: str) -> Dict[str, Any]:
        """Execute generated Python code to create dashboard charts (legacy/plotly support)."""
        import plotly.express as px
        import plotly.graph_objects as go
        
        exec_globals = {
            'pd': pd,
            'np': np,
            'px': px,
            'go': go
        }
        exec_locals = {}
        
        try:
            exec(code, exec_globals, exec_locals)
            
            if 'generate_charts' not in exec_locals:
                return {"error": "Function 'generate_charts' not found in generated code"}
            
            generate_charts = exec_locals['generate_charts']
            charts = generate_charts(df)
            
            # Convert Plotly figures to JSON for frontend
            clean_charts = []
            for chart in charts:
                fig = chart.get('figure')
                if fig:
                    # Handle both Figure objects and dicts
                    if hasattr(fig, 'to_json'):
                        chart['figure'] = json.loads(fig.to_json())
                    elif isinstance(fig, dict):
                         pass # data is already dict-like
                clean_charts.append(sanitize_data(chart))
                
            return {"charts": clean_charts, "code": code}
            
        except Exception as e:
            return {"error": f"Error executing dashboard code: {str(e)}", "code": code}

    @staticmethod
    def execute_single_chart_code(df: pd.DataFrame, code: str) -> Dict[str, Any]:
        """Execute generated Python code to create a single chart (legacy/plotly support)."""
        import plotly.express as px
        import plotly.graph_objects as go
        
        exec_globals = {
            'pd': pd,
            'np': np,
            'px': px,
            'go': go
        }
        exec_locals = {}
        
        try:
            exec(code, exec_globals, exec_locals)
            
            if 'generate_single_chart' not in exec_locals:
                raise Exception("Function 'generate_single_chart' not found in generated code")
            
            generate_single_chart = exec_locals['generate_single_chart']
            chart = generate_single_chart(df)
            
            # Convert Plotly figure to JSON
            fig = chart.get('figure')
            if fig:
                if hasattr(fig, 'to_json'):
                    chart['figure'] = json.loads(fig.to_json())
                
            return sanitize_data(chart)
            
        except Exception as e:
            raise Exception(f"Error executing chart code: {str(e)}")
