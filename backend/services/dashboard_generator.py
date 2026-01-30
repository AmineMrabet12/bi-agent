import math
import plotly.graph_objects as go
import plotly.express as px
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
import traceback
import json

def _sanitize_float(x: float) -> Optional[float]:
    """Convert float to JSON-compliant value (replace nan/inf with None)."""
    if math.isnan(x) or math.isinf(x):
        return None
    return float(x)

def clean_figure_dict(fig_dict: Any) -> Any:
    """Recursively clean figure dictionary to ensure JSON serialization"""
    if isinstance(fig_dict, (np.integer, np.int64, np.int32, np.int16, np.int8)):
        return int(fig_dict)
    elif isinstance(fig_dict, (np.floating, np.float64, np.float32, np.float16)):
        v = float(fig_dict)
        return _sanitize_float(v)
    elif isinstance(fig_dict, float):
        return _sanitize_float(fig_dict)
    elif isinstance(fig_dict, np.bool_):
        return bool(fig_dict)
    elif isinstance(fig_dict, np.ndarray):
        return clean_figure_dict(fig_dict.tolist())
    elif isinstance(fig_dict, dict):
        cleaned = {}
        for key, value in fig_dict.items():
            try:
                cleaned[key] = clean_figure_dict(value)
            except (TypeError, ValueError):
                # Skip problematic keys
                continue
        return cleaned
    elif isinstance(fig_dict, (list, tuple)):
        cleaned = []
        for item in fig_dict:
            try:
                cleaned.append(clean_figure_dict(item))
            except (TypeError, ValueError):
                # Skip problematic items
                continue
        return cleaned
    elif pd.isna(fig_dict):
        return None
    else:
        # Try to convert to native Python type
        try:
            if hasattr(fig_dict, '__dict__'):
                # Skip objects with __dict__ that can't be serialized
                return str(fig_dict)
            return fig_dict
        except:
            return str(fig_dict)

class DashboardGenerator:
    """Executes BI Agent generated code to create dashboards"""
    
    @staticmethod
    def fix_generated_code(code: str, available_columns: List[str]) -> str:
        """
        Post-process generated code to fix common issues.
        Keep this minimal: only ensure reset_index and rename count column.
        """
        import re

        # Ensure groupby().size() creates a 'count' column
        # Note: .size() returns a Series, so reset_index(name='count') works
        code = re.sub(
            r"(df\.groupby\([^)]+\)\.size\(\))",
            r"\1.reset_index(name='count')",
            code
        )

        # Normalize common misspelling 'counts' -> 'count'
        code = re.sub(r"\bcounts\b", "count", code)

        # Add reset_index() after groupby().method() if missing
        # BUT: only add reset_index() without name parameter for non-size() operations
        def add_reset_index(match):
            text = match.group(0)
            if '.reset_index()' in text or "reset_index(name=" in text:
                return text
            # For size(), we already handled it above
            if '.size()' in text:
                return text
            # For other operations, add reset_index() without name parameter
            return text + ".reset_index()"

        groupby_pattern = r"df\.groupby\([^)]+\)\.(sum|mean|count|max|min|first|last|agg)\(\)"
        code = re.sub(groupby_pattern, add_reset_index, code)

        # Fix reset_index(name=...) - name parameter only works on Series.size(), not DataFrame
        def fix_reset_index(line: str) -> str:
            # Pattern: .reset_index(name='something') 
            # This ONLY works on Series.size().reset_index(name='count')
            # For DataFrame operations, reset_index() doesn't accept name parameter
            if 'reset_index(' in line and 'name=' in line:
                # Check if it's immediately after .size() - this is the ONLY valid case
                # Pattern: ...size().reset_index(name='...')
                if re.search(r"\.size\(\)\s*\.\s*reset_index\s*\(\s*name\s*=", line):
                    # This is valid - Series.size().reset_index(name='count') works
                    # Normalize to 'count' if needed
                    line = re.sub(
                        r"reset_index\([^)]*name\s*=\s*['\"]([^'\"]+)['\"][^)]*\)",
                        lambda m: f"reset_index(name='count')" if m.group(1) != 'count' else m.group(0),
                        line
                    )
                else:
                    # This is INVALID - DataFrame.reset_index() doesn't accept name parameter
                    # Remove the name parameter completely
                    line = re.sub(
                        r"reset_index\(\s*name\s*=\s*['\"][^'\"]+['\"]\s*\)",
                        "reset_index()",
                        line
                    )
                    line = re.sub(
                        r"reset_index\([^)]*,\s*name\s*=\s*['\"][^'\"]+['\"]\s*\)",
                        "reset_index()",
                        line
                    )
            return line

        lines = []
        for l in code.split('\n'):
            # Replace x='index'/y='index' with first available column if any
            if re.search(r"(x|y|names|color|facet_col|facet_row)=['\"]index['\"]", l):
                if available_columns:
                    first_col = available_columns[0]
                    l = l.replace("'index'", f"'{first_col}'").replace('"index"', f'"{first_col}"')
            l = fix_reset_index(l)
            lines.append(l)

        fixed_code = '\n'.join(lines)

        # Final pass: ensure plotly args (x, y, values, names) reference existing columns
        # Track variable assignments and their resulting columns
        def replace_if_missing(text: str, arg: str) -> str:
            pattern = rf"{arg}\s*=\s*['\"]([^'\"]+)['\"]"
            matches = list(re.finditer(pattern, text))
            
            if not matches:
                return text
            
            lines = text.split('\n')
            repls = []
            
            # First pass: build a map of variable names to their available columns
            var_columns = {}  # {var_name: set of columns}
            
            for i, line in enumerate(lines):
                # Pattern: var_name = df.groupby('col').size().reset_index(name='count')
                var_assign_match = re.search(r"(\w+)\s*=\s*.*groupby\s*\(\s*['\"]([^'\"]+)['\"]\s*\)", line)
                if var_assign_match:
                    var_name = var_assign_match.group(1)
                    groupby_col = var_assign_match.group(2)
                    
                    # Check what operation follows groupby
                    if re.search(r"\.size\(\)\s*\.\s*reset_index\s*\(\s*name\s*=\s*['\"]count['\"]", line):
                        # groupby().size().reset_index(name='count') -> groupby_col + 'count'
                        var_columns[var_name] = {groupby_col, 'count'}
                    elif re.search(r"\.(mean|sum|count|max|min|first|last|agg)\s*\(\s*\)", line):
                        # groupby().mean() etc. -> groupby_col + potentially other cols
                        # Check if there's a column selection before groupby
                        col_select = re.search(r"\[['\"]([^'\"]+)['\"]\]\s*\.\s*groupby", line)
                        if col_select:
                            var_columns[var_name] = {groupby_col, col_select.group(1)}
                        else:
                            var_columns[var_name] = {groupby_col}
            
            for m in matches:
                col = m.group(1)
                line_num = text[:m.start()].count('\n')
                line = lines[line_num] if line_num < len(lines) else ""
                
                # Determine available columns based on context
                available_in_context = set(available_columns)
                
                # Check if this plotly call uses a variable (e.g., px.pie(data, ...))
                # Look for the variable name in the line
                var_used = None
                for var_name in var_columns.keys():
                    # Check if this variable is used in the plotly call
                    # Pattern: px.pie(var_name, ...) or px.pie(data_frame=var_name, ...)
                    if re.search(rf"(px\.|go\.)\w+\s*\(\s*{var_name}\s*,|data_frame\s*=\s*{var_name}|{var_name}\s*,", line):
                        var_used = var_name
                        break
                
                if var_used and var_used in var_columns:
                    # Use columns from the variable
                    available_in_context = var_columns[var_used]
                else:
                    # Look backwards for groupby operations in the same line or nearby
                    context_lines = lines[max(0, line_num-5):line_num+1]
                    context_text = '\n'.join(context_lines)
                    
                    # Pattern 1: groupby().size().reset_index(name='count')
                    size_match = re.search(r"groupby\s*\(\s*['\"]([^'\"]+)['\"]\s*\)\s*\.\s*size\s*\(\s*\)\s*\.\s*reset_index\s*\(\s*name\s*=\s*['\"]count['\"]", context_text)
                    if size_match:
                        groupby_col = size_match.group(1)
                        available_in_context = {groupby_col, 'count'}
                    else:
                        # Pattern 2: groupby().mean()/sum()/etc.
                        groupby_match = re.search(r"groupby\s*\(\s*['\"]([^'\"]+)['\"]\s*\)", context_text)
                        if groupby_match:
                            groupby_col = groupby_match.group(1)
                            col_select_match = re.search(r"\[['\"]([^'\"]+)['\"]\]\s*\.\s*groupby", context_text)
                            if col_select_match:
                                available_in_context = {groupby_col, col_select_match.group(1)}
                            else:
                                available_in_context = {groupby_col}
                
                # Check if column exists in context
                if col not in available_in_context and col not in ("count", "proportion", "rate", "Rate", "percentage", "Percentage", "value", "Value"):
                    # Choose replacement based on arg type
                    if arg == "names":
                        # For pie charts, use the groupby column if available
                        non_count = [c for c in available_in_context if c != "count"]
                        new_col = non_count[0] if non_count else (list(available_in_context)[0] if available_in_context else (available_columns[0] if available_columns else "count"))
                    elif arg in ("y", "values"):
                        # Prefer 'count' for values
                        if "count" in available_in_context:
                            new_col = "count"
                        else:
                            new_col = list(available_in_context)[0] if available_in_context else (available_columns[0] if available_columns else "count")
                    else:  # x, color, etc.
                        # Prefer non-count column
                        non_count_cols = [c for c in available_in_context if c != "count"]
                        new_col = non_count_cols[0] if non_count_cols else (list(available_in_context)[0] if available_in_context else (available_columns[0] if available_columns else "count"))
                    
                    repls.append((m.start(), m.end(), new_col))
            
            if not repls:
                return text
            
            # Apply replacements from end to start
            result = text
            for start, end, new_col in reversed(repls):
                result = result[:start] + f"{arg}='{new_col}'" + result[end:]
            return result

        fixed_code = replace_if_missing(fixed_code, "x")
        fixed_code = replace_if_missing(fixed_code, "y")
        fixed_code = replace_if_missing(fixed_code, "values")
        fixed_code = replace_if_missing(fixed_code, "names")
        
        # Fix aggregation on object columns - add type checking
        def fix_agg_on_object(line: str) -> str:
            # Pattern: .agg(...) or .mean() on potentially object columns
            if re.search(r"\.(agg|mean|sum|std)\(\)", line):
                # Check if we can add type filtering
                # This is complex, so we'll add a try-except wrapper instead
                if 'try:' not in line and 'except' not in line:
                    # Try to wrap in a safer way - but this is tricky without more context
                    pass
            return line
        
        # Add type checking for aggregations
        lines = fixed_code.split('\n')
        fixed_lines = []
        for i, line in enumerate(lines):
            # Check for mean/sum/agg on potentially object columns
            if re.search(r"\.(mean|sum|std|agg)\(\)", line) and 'dtype' not in line.lower():
                # Add a check to ensure numeric columns
                # This is best handled by the AI in the prompt, but we can add a safety check
                if 'df[' in line or 'data[' in line:
                    # Try to add numeric check - but this requires more context
                    pass
            fixed_lines.append(line)
        fixed_code = '\n'.join(fixed_lines)

        # Wrap the generate_charts function to catch errors per-chart
        # We inject a wrapper that makes chart creation resilient
        wrapper_code = '''
# Safe chart creation wrapper
def _safe_create_chart(chart_func, title, chart_type):
    try:
        fig = chart_func()
        if fig is not None:
            return {"title": title, "figure": fig, "type": chart_type}
    except Exception as e:
        print(f"Warning: Failed to create chart '{title}': {str(e)}")
    return None
'''
        # Insert wrapper at the beginning if not already there
        if '_safe_create_chart' not in fixed_code:
            fixed_code = wrapper_code + '\n' + fixed_code

        return fixed_code
    
    # Holds the latest agent-generated code so we can re-exec if needed
    _latest_agent_code: str = ""

    @staticmethod
    def generate_safe_charts(df: pd.DataFrame) -> List[Dict[str, Any]]:
        """
        Placeholder: no predefined fallback charts. Agent code must produce charts.
        """
        return []
    
    @staticmethod
    def execute_dashboard_code(df: pd.DataFrame, code: str) -> Dict[str, Any]:
        """Execute the BI Agent generated code to create dashboard charts"""
        
        # Prepare the execution environment
        exec_globals = {
            'pd': pd,
            'px': px,
            'go': go,
            'np': np,
            'df': df,
            '__builtins__': __builtins__
        }
        
        exec_locals = {}
        
        try:
            # Fix common issues in the generated code
            available_columns = list(df.columns)
            print(f"DEBUG: DataFrame has {len(df)} rows and columns: {available_columns}")
            print(f"DEBUG: Original code length: {len(code)} chars")
            
            fixed_code = DashboardGenerator.fix_generated_code(code, available_columns)
            print(f"DEBUG: Fixed code length: {len(fixed_code)} chars")
            print(f"DEBUG: Fixed code preview (first 500 chars):\n{fixed_code[:500]}")
            
            # Execute the fixed code
            exec(fixed_code, exec_globals, exec_locals)
            print(f"DEBUG: Code executed successfully. Defined symbols: {list(exec_locals.keys())}")
            
            # Get the generate_charts function
            if 'generate_charts' not in exec_locals:
                all_funcs = [k for k, v in exec_locals.items() if callable(v)]
                raise ValueError(f"Generated code must define a 'generate_charts' function. Found callable functions: {all_funcs}")
            
            generate_charts_func = exec_locals['generate_charts']
            print(f"DEBUG: Found generate_charts function, calling it...")
            
            # Execute the function to get charts - with error recovery
            charts_list = []
            try:
                charts_list = generate_charts_func(df)
                print(f"DEBUG: generate_charts returned: {type(charts_list)}, length: {len(charts_list) if charts_list else 0}")
            except Exception as chart_error:
                print(f"DEBUG: generate_charts failed with: {str(chart_error)}")
                # Try to extract any partial charts from the locals
                if 'charts' in exec_locals:
                    charts_list = exec_locals['charts']
                    print(f"DEBUG: Recovered {len(charts_list)} charts from exec_locals")
            
            # Filter out None values (from _safe_create_chart failures)
            if charts_list:
                charts_list = [c for c in charts_list if c is not None]
            
            if not charts_list:
                raise ValueError("Generated code returned no charts. Ensure generate_charts returns a list of chart dicts.")
            
            # Process charts into the expected format
            processed_charts = []
            for idx, chart in enumerate(charts_list):
                if not isinstance(chart, dict):
                    print(f"Warning: Chart {idx} is not a dict, skipping")
                    continue
                
                fig = chart.get("figure")
                if fig is None:
                    print(f"Warning: Chart {idx} has no 'figure' key, skipping")
                    continue
                
                # Ensure figure has proper layout
                if hasattr(fig, 'update_layout'):
                    fig.update_layout(height=400, showlegend=True, template="plotly_white", margin=dict(b=90, t=60, l=60, r=60))
                
                # Convert figure to dict and clean it
                fig_dict = None
                if hasattr(fig, 'to_dict'):
                    try:
                        fig_dict = fig.to_dict()
                        # Clean the figure dictionary to ensure JSON serialization
                        fig_dict = clean_figure_dict(fig_dict)
                        if fig_dict:
                            print(f"Successfully processed chart {idx}: {chart.get('title', 'Untitled')}")
                        else:
                            print(f"Warning: Chart {idx} figure dict is empty after cleaning")
                            continue
                    except Exception as e:
                        print(f"Warning: Could not convert figure to dict for chart {idx}: {str(e)}")
                        continue
                else:
                    print(f"Warning: Chart {idx} figure has no to_dict method")
                    continue
                
                # Only add chart if we have a valid figure dict
                if fig_dict:
                    processed_charts.append({
                        "title": chart.get("title", "Untitled Chart"),
                        "type": chart.get("type", "bar"),
                        "figure": fig_dict,
                        "html": fig.to_html(include_plotlyjs='cdn') if hasattr(fig, 'to_html') else None
                    })
            
            print(f"Total charts processed: {len(processed_charts)} out of {len(charts_list)}")
            
            if not processed_charts:
                error_msg = f"Code executed successfully but no valid charts were produced. Generated {len(charts_list)} charts but none could be processed."
                print(f"ERROR: {error_msg}")
                return {
                    "charts": [],
                    "code": code,
                    "error": error_msg
                }
            
            return {
                "charts": processed_charts,
                "code": code
            }
        
        except Exception as e:
            error_trace = traceback.format_exc()
            error_msg = f"Error executing dashboard code: {str(e)}\n\nTraceback:\n{error_trace}"
            print(f"ERROR: {error_msg}")
            return {
                "charts": [],
                "code": code,
                "error": error_msg
            }
    
    @staticmethod
    def execute_single_chart_code(df: pd.DataFrame, code: str) -> Dict[str, Any]:
        """Execute code that defines generate_single_chart(df) and returns one chart dict."""
        exec_globals = {
            'pd': pd,
            'px': px,
            'go': go,
            'np': np,
            'df': df,
            '__builtins__': __builtins__
        }
        exec_locals = {}
        try:
            available_columns = list(df.columns)
            fixed_code = DashboardGenerator.fix_generated_code(code, available_columns)
            exec(fixed_code, exec_globals, exec_locals)
            if 'generate_single_chart' not in exec_locals:
                raise ValueError("Generated code must define a 'generate_single_chart' function.")
            chart = exec_locals['generate_single_chart'](df)
            if not chart or not isinstance(chart, dict):
                raise ValueError("generate_single_chart must return a dict with keys: title, figure, type.")
            # Accept both "figure" and "fig" (AI sometimes returns "fig")
            fig = chart.get("figure") or chart.get("fig")
            if fig is None:
                # If chart has a Plotly figure-like object as the only value, use it
                for k, v in chart.items():
                    if v is not None and hasattr(v, 'to_dict') and hasattr(v, 'update_layout'):
                        fig = v
                        break
                if fig is None:
                    raise ValueError(
                        "Chart dict must contain a 'figure' or 'fig' key with a Plotly figure. "
                        f"Got keys: {list(chart.keys())}"
                    )
            if hasattr(fig, 'update_layout'):
                fig.update_layout(height=400, showlegend=True, template="plotly_white", margin=dict(b=90, t=60, l=60, r=60))
            fig_dict = fig.to_dict() if hasattr(fig, 'to_dict') else None
            if not fig_dict:
                raise ValueError("Figure could not be converted to dict.")
            fig_dict = clean_figure_dict(fig_dict)
            return {
                "title": chart.get("title", "Untitled Chart"),
                "type": chart.get("type", "bar"),
                "figure": fig_dict,
                "html": fig.to_html(include_plotlyjs='cdn') if hasattr(fig, 'to_html') else None
            }
        except Exception as e:
            raise Exception(f"Error executing single chart code: {str(e)}")
    
    @staticmethod
    def generate_dashboard(df: pd.DataFrame, agent_code_result: Dict[str, Any]) -> Dict[str, Any]:
        """Generate complete dashboard from BI Agent generated code"""
        code = agent_code_result.get("code", "")
        
        if not code:
            raise ValueError("No code provided for dashboard generation")
        
        # cache latest agent code for potential re-exec
        DashboardGenerator._latest_agent_code = code

        result = DashboardGenerator.execute_dashboard_code(df, code)
        
        return {
            "charts": result["charts"],
            "code": result["code"],
            "columns": agent_code_result.get("columns", []),
            "summary": agent_code_result.get("summary", {})
        }

