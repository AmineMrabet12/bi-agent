import plotly.graph_objects as go
import plotly.express as px
import pandas as pd
import numpy as np
from typing import Dict, Any, List
import traceback
import json

def clean_figure_dict(fig_dict: Any) -> Any:
    """Recursively clean figure dictionary to ensure JSON serialization"""
    if isinstance(fig_dict, (np.integer, np.int64, np.int32, np.int16, np.int8)):
        return int(fig_dict)
    elif isinstance(fig_dict, (np.floating, np.float64, np.float32, np.float16)):
        return float(fig_dict)
    elif isinstance(fig_dict, np.bool_):
        return bool(fig_dict)
    elif isinstance(fig_dict, np.ndarray):
        return fig_dict.tolist()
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
        code = re.sub(
            r"(df\.groupby\([^)]+\)\.size\(\))",
            r"\1.reset_index(name='count')",
            code
        )

        # Normalize common misspelling 'counts' -> 'count'
        code = re.sub(r"\bcounts\b", "count", code)

        # Add reset_index() after groupby().method() if missing
        def add_reset_index(match):
            text = match.group(0)
            if '.reset_index()' in text or "reset_index(name='count')" in text:
                return text
            # insert just after the method call
            return text + ".reset_index()"

        groupby_pattern = r"df\.groupby\([^)]+\)\.(size|sum|mean|count|max|min|first|last|agg)\(\)"
        code = re.sub(groupby_pattern, add_reset_index, code)

        # Remove invalid reset_index(name=...) on DataFrame (keep only on size())
        def fix_reset_index(line: str) -> str:
            if 'reset_index(' in line and 'name=' in line:
                if '.size().' in line or ".size().reset_index" in line:
                    # normalize name to 'count'
                    line = re.sub(r"reset_index\([^)]*name\s*=\s*['\"][^'\"]+['\"][^)]*\)", "reset_index(name='count')", line)
                else:
                    line = re.sub(r"reset_index\([^)]*name\s*=\s*[^,)]+[^)]*\)", "reset_index()", line)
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
        def replace_if_missing(text: str, arg: str) -> str:
            pattern = rf"{arg}\s*=\s*['\"]([^'\"]+)['\"]"
            matches = re.finditer(pattern, text)
            # choose sensible fallbacks
            fallback_first = "count" if "count" in available_columns else (available_columns[0] if available_columns else "count")
            fallback_second = None
            if len(available_columns) > 1:
                fallback_second = available_columns[1]
            elif "count" in available_columns:
                fallback_second = "count"
            else:
                fallback_second = fallback_first

            repls = []
            for m in matches:
                col = m.group(1)
                if col not in available_columns and col not in ("count", "proportion", "rate", "Rate"):
                    # decide replacement
                    if arg in ("y", "values"):
                        new_col = fallback_second
                    else:
                        new_col = fallback_first
                    repls.append((m.start(), m.end(), new_col))
            if not repls:
                return text
            # apply replacements from end to start
            result = text
            for start, end, new_col in reversed(repls):
                result = result[:start] + f"{arg}='{new_col}'" + result[end:]
            return result

        fixed_code = replace_if_missing(fixed_code, "x")
        fixed_code = replace_if_missing(fixed_code, "y")
        fixed_code = replace_if_missing(fixed_code, "values")
        fixed_code = replace_if_missing(fixed_code, "names")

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
                    fig.update_layout(height=400, showlegend=True, template="plotly_white")
                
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

