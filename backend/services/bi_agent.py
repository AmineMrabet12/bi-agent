import os
from google import genai
from google.genai import types
from typing import Dict, Any, List
import json
import pandas as pd
from dotenv import load_dotenv

load_dotenv()

class BIAgent:
    """BI Agent using Google Gemini API for data analysis and reasoning"""
    
    def __init__(self, api_key: str = None, model: str = "gemini-3-flash-preview"):
        self.api_key = api_key or os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")
        if not self.api_key:
            raise ValueError("GEMINI_API_KEY or GOOGLE_API_KEY is required")
        
        self.client = genai.Client(api_key=self.api_key)
        self.model_name = model
    
    def _generate_content(self, system_instruction: str, prompt: str, json_mode: bool = False) -> str:
        """Helper to generate content with Gemini"""
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json" if json_mode else "text/plain"
        )
        
        try:
            response = self.client.models.generate_content(
                model=self.model_name,
                contents=prompt,
                config=config
            )
            return response.text
        except Exception as e:
            raise Exception(f"Gemini API Error: {str(e)}")

    def analyze_data(self, data_summary: Dict[str, Any], sample_data: str, user_request: str = "", is_cleaned_data: bool = False) -> Dict[str, Any]:
        """Analyze data and suggest cleaning operations"""
        
        user_request_section = ""
        if user_request and user_request.strip():
            user_request_section = f"""

User's Specific Request:
{user_request.strip()}

Please address the user's request while also considering general data quality issues. If the user's request is specific, prioritize it in your suggestions."""
        
        cleaned_data_context = ""
        if is_cleaned_data:
            cleaned_data_context = """

IMPORTANT: You are analyzing CLEANED DATA that has already undergone previous cleaning operations.
- Do NOT suggest operations that have already been applied (e.g., if duplicates count is 0, don't suggest removing duplicates)
- Focus on remaining issues or NEW cleaning opportunities
- Consider that missing values may have been filled, duplicates removed, etc.
- Only suggest operations that address CURRENT issues visible in the data summary"""
        
        # Check data quality metrics
        duplicates_count = data_summary.get("duplicates", 0)
        missing_values = data_summary.get("missing_values", {})
        total_missing = sum(v for v in missing_values.values() if isinstance(v, (int, float)))
        
        data_context = f"""
Current Data Quality Metrics:
- Duplicates: {duplicates_count}
- Total Missing Values: {total_missing}
- Shape: {data_summary.get('shape', 'N/A')}
"""
        
        prompt = f"""Analyze the following data summary and suggest data cleaning operations.

{data_context}
{cleaned_data_context}

Data Summary:
{json.dumps(data_summary, indent=2)}

Sample Data (first 5 rows):
{sample_data}
{user_request_section}

CRITICAL RULES:
1. If duplicates count is 0 or very low, DO NOT suggest remove_duplicates operation
2. If missing values are already filled (low or zero missing values), DO NOT suggest fill_missing for those columns
3. Only suggest operations that address CURRENT issues visible in the data summary
4. If analyzing cleaned data, focus on remaining issues or new opportunities, not already-fixed problems
5. Be precise: check the actual values in the summary before suggesting operations

Your task:
1. Identify CURRENT data quality issues (missing values, duplicates, outliers, inconsistencies, etc.)
2. Suggest specific cleaning operations to improve data quality - ONLY for issues that actually exist
3. Explain the reasoning behind each operation
4. Estimate the expected impact
{f"5. Address the user's specific request: {user_request.strip()}" if user_request and user_request.strip() else ""}

Respond in JSON format with the following structure:
{{
    "operations": [
        {{
            "operation_type": "remove_duplicates|fill_missing|remove_outliers|normalize_column|convert_type|drop_columns",
            "description": "Clear description of what this operation does",
            "columns_affected": ["column1", "column2"],
            "parameters": {{"method": "mean|median|mode|forward_fill|backward_fill|value", "value": "optional_value"}}
        }}
    ],
    "reasoning": "Overall reasoning for the cleaning approach",
    "expected_impact": "What improvements are expected after cleaning"
}}

Be specific and actionable. Only suggest operations that are clearly needed based on the CURRENT data summary. Do not suggest operations for issues that have already been resolved."""

        system_instruction = "You are an expert BI analyst specializing in data quality and cleaning."

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            raise Exception(f"Error in BI Agent analysis: {str(e)}")
    
    def generate_dashboard_code(self, cleaned_data_summary: Dict[str, Any], sample_data: str, columns: List[str]) -> Dict[str, Any]:
        """Generate JSON dashboard configuration based on data"""
        
        system_instruction = "You are an expert Data Visualization Engineer and UI/UX Designer. You design modern, clean, and insightful dashboards. You output strictly valid JSON data that defines the charts, their configuration, and the aggregated data points needed to render them in a React application using Recharts."
        
        prompt = (
            "Analyze the following data and generate a comprehensive dashboard configuration in JSON format.\n"
            "The dashboard should contain 12-15 diverse, meaningful charts that tell a story about the data.\n\n"
            "Data Summary:\n"
            f"{json.dumps(cleaned_data_summary, indent=2)}\n\n"
            "Available Columns:\n"
            f"{columns}\n\n"
            "Sample Data:\n"
            f"{sample_data}\n\n"
            "REQUIREMENTS:\n"
            "1. Generate a JSON object with a 'charts' key containing a list of chart objects.\n"
            "2. Each chart object must have:\n"
            "   - 'id': unique string id\n"
            "   - 'title': professional title\n"
            "   - 'type': one of 'bar', 'line', 'pie', 'area', 'scatter', 'kpi', 'radar', 'funnel', 'treemap' (for single metrics)\n"
            "   - 'description': short explanation of what the chart shows\n"
            "   - 'config': object with 'xAxisKey' (column name), 'yAxisKeys' (list of column names or 'count'), 'colors' (list of hex codes)\n"
            "   - 'data_code': Python code snippet that transforms the input dataframe `df` into a list of dictionaries `chart_data`. \n"
            "     The code must assign the result to a variable named `chart_data`.\n"
            "     Example data_code: \"chart_data = df.groupby('Category')['Sales'].sum().reset_index().to_dict('records')\"\n\n"
            "CHART TYPES GUIDANCE:\n"
            "- 'kpi': Use for single important numbers (Total Sales, Average Score, etc.). `data_code` should result in [{'label': 'Label', 'value': 123}]\n"
            "- 'bar', 'line', 'area': Good for trends and comparisons. data_code should produce list of dicts with x and y values.\n"
            "- 'pie': GOOD for proportions. data_code should produce list of dicts with name and value keys. Use for Categorical < 8 items.\n"
            "- 'radar': Great for comparing multiple variables (3+) across categories or for scoring/performance profiles. data_code: list of dicts with 'subject' (axis) and 'A', 'B' (values).\n"
            "- 'funnel': Use for stages in a process (e.g. Sales Pipeline, User Journey). data_code: list of dicts with 'stage' and 'value', sorted descending.\n"
            "- 'treemap': Use for hierarchical data or showing part-to-whole relationships with nested categories. data_code: list of dicts with 'name', 'size', 'parent' (optional).\n"
            "\n"
            "Provide ONLY the JSON output. No markdown, no explanations."
        )

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        
        except Exception as e:
            raise Exception(f"Error in dashboard generation: {str(e)}")

    def generate_data_quality_code(
        self,
        data_summary: Dict[str, Any],
        sample_data: str,
        columns: List[str],
    ) -> Dict[str, Any]:
        """Generate Python code for data quality visualizations."""
        prompt = (
            "Write Python code that defines generate_charts(df) and returns a list of dicts. "
            "Each dict MUST have: 'title' (string), 'figure' (Plotly figure), 'type' (string e.g. 'bar','box','indicator').\n\n"
            "Data Summary:\n"
            f"{json.dumps(data_summary, indent=2)}\n\n"
            "Available Columns (use ONLY these names):\n"
            f"{columns}\n\n"
            "Sample (first 5 rows):\n"
            f"{sample_data}\n\n"
            "--- CHECKLIST: YOU MUST INCLUDE THESE CHARTS (one by one, in code) ---\n\n"
            "CHART 1 - Missing % per column (REQUIRED only if there are missing values)\n"
            "  SKIP this chart entirely if df.isnull().sum().sum() == 0 (no missing values). Otherwise: missing_pct = (df.isnull().sum() / len(df) * 100); x=column names, y=missing_pct. Bar chart with go.Bar or px.bar. "
            "Title: 'Missing values by column (%)'. Rotate x labels -45. Add text on bars showing the percentage.\n\n"
            "CHART 2 - Overall completeness KPI (REQUIRED)\n"
            "  completeness_pct = (1 - df.isnull().sum().sum() / (df.size)) * 100. Use go.Indicator(mode='gauge+number', value=completeness_pct, number={'suffix': '%'}, title={'text': 'Dataset completeness %'}, gauge={'axis': {'range': [0, 100]}, 'bar': {'color': 'green'}}). "
            "Title: 'Overall completeness'. TYPE: 'indicator'.\n\n"
            "CHART 3 - Duplicates (REQUIRED)\n"
            "  n_dup = df.duplicated().sum(); n_uniq = len(df) - n_dup. Bar chart with two bars: 'Duplicates' and 'Unique rows', heights [n_dup, n_uniq]. "
            "Title: 'Duplicate vs unique rows'. Use colors: coral for Duplicates, steelblue for Unique.\n\n"
            "CHART 4 - Duplicate % KPI (REQUIRED)\n"
            "  dup_pct = (df.duplicated().sum() / len(df)) * 100. Use go.Indicator(mode='gauge+number', value=dup_pct, number={'suffix': '%'}, title={'text': 'Duplicate records %'}, gauge={'axis': {'range': [0, 100]}}). "
            "Title: 'Duplicate records %'. TYPE: 'indicator'.\n\n"
            "CHART 5 - Boxplot for numeric columns (REQUIRED if df has numeric columns)\n"
            "  For each numeric column (df.select_dtypes(include=[np.number]).columns), create ONE box plot: px.box(df, y=col_name) or go.Box(y=df[col_name]). "
            "If multiple numeric columns, either one figure with multiple box traces (go.Figure add_trace for each) or one box per column in separate charts. Title: 'Outliers: <column name>' or 'Numeric ranges and outliers'.\n\n"
            "CHART 6 - Data Quality Radar (REQUIRED)\n"
            "  Compute: completeness = (1 - df.isnull().sum().sum()/df.size)*100; uniqueness = (1 - df.duplicated().sum()/len(df))*100; set validity and consistency to 100 or derive if possible. "
            "Use go.Figure(data=go.Scatterpolar(r=[completeness, uniqueness, validity, consistency], theta=['Completeness','Uniqueness','Validity','Consistency'], fill='toself')). "
            "Layout: polar=dict(radialaxis=dict(visible=True, range=[0, 100])). Title: 'Data quality score'.\n\n"
            "CHART 7 - Null heatmap (REQUIRED only if df has fewer than 500 rows AND df.isnull().sum().sum() > 0)\n"
            "  SKIP if no missing values. Otherwise: take first min(200, len(df)) rows. z = df.head(200).isnull().astype(int).T.values; x = list(range(z.shape[1])); y = list(df.columns). "
            "go.Figure(data=go.Heatmap(z=z, x=x, y=y, colorscale=[[0,'white'],[1,'coral']])). Title: 'Where missing values occur (rows x columns)'.\n\n"
            "CHART 8 - Histogram for first numeric column (REQUIRED if numeric columns exist)\n"
            "  col = df.select_dtypes(include=[np.number]).columns[0]; px.histogram(df, x=col, nbins=30, title=f'Distribution of {{col}} (validity check)').\n\n"
            "CHART 9 - Row count over time (REQUIRED only if df has at least one datetime column)\n"
            "  Pick first datetime column; df[col] = pd.to_datetime(df[col], errors='coerce'); daily = df.groupby(df[col].dt.date).size().reset_index(name='count'); px.line(daily, x=col, y='count', title='Row count over time').\n\n"
            "--- CODE STRUCTURE ---\n"
            "def generate_charts(df):\n"
            "  charts = []\n"
            "  # For each chart above, use try/except and append: charts.append({'title': '...', 'figure': fig, 'type': 'bar'})\n"
            "  return charts\n\n"
            "RULES: Use only pandas, plotly.express as px, plotly.graph_objects as go, numpy as np. Use column names from the list only. "
            "After groupby().size() use .reset_index(name='count'). Wrap each chart in try/except; on failure continue. "
            "Every figure: fig.update_layout(template='plotly_white', height=350 or 400, margin=dict(b=80)). "
            "Respond with VALID PYTHON CODE ONLY (no markdown start/end blocks, no explanation).\n"
        )
        
        system_instruction = (
            "You output only Python code. You define generate_charts(df) that returns a list of dicts with keys title, figure, type. "
            "You MUST create specific data quality charts: missing values, completeness, duplicates, boxplots, radar score, etc. "
            "No explanations, only code."
        )

        try:
            code = self._generate_content(system_instruction, prompt)
            
            if code.startswith("```python"):
                code = code[9:]
            elif code.startswith("```"):
                code = code[3:]
            if code.endswith("```"):
                code = code[:-3]
            code = code.strip()
            
            return {"code": code, "columns": columns, "summary": data_summary}
        except Exception as e:
            raise Exception(f"Error generating data quality code: {str(e)}")

    def generate_more_dashboard_code(
        self,
        cleaned_data_summary: Dict[str, Any],
        sample_data: str,
        columns: List[str],
        existing_chart_titles: List[str],
    ) -> Dict[str, Any]:
        """Generate ADDITIONAL dashboard charts in Recharts JSON format."""
        existing_titles_str = ", ".join(f'"{t}"' for t in existing_chart_titles) if existing_chart_titles else "(none yet)"
        
        system_instruction = "You are an expert Data Visualization Engineer. You design modern Recharts-compatible JSON configurations for dashboards. You create only additional, non-duplicate visualizations."
        
        prompt = (
            "The user already has a dashboard with these chart titles:\n"
            f"[{existing_titles_str}]\n\n"
            "Based on the same cleaned data, generate a JSON configuration for 3-5 ADDITIONAL charts that are DIFFERENT from the above.\n"
            "Do NOT duplicate existing visualizations. Choose new angles, different dimensions, and new chart types.\n\n"
            "Data Summary:\n"
            f"{json.dumps(cleaned_data_summary, indent=2)}\n\n"
            "Available Columns:\n"
            f"{columns}\n\n"
            "Sample Data:\n"
            f"{sample_data}\n\n"
            "REQUIREMENTS:\n"
            "1. Generate a JSON object with a 'charts' key containing a list of chart objects.\n"
            "2. Each chart object must have:\n"
            "   - 'id': unique string id\n"
            "   - 'title': professional title\n"
            "   - 'type': one of 'bar', 'line', 'pie', 'area', 'scatter', 'kpi', 'radar', 'funnel', 'treemap'\n"
            "   - 'description': short explanation\n"
            "   - 'config': object with 'xAxisKey' (column name), 'yAxisKeys' (list of column names or 'count'), 'colors' (list of hex codes)\n"
            "   - 'data_code': Python code snippet that transforms the input dataframe `df` into `chart_data` list of dicts.\n\n"
            "Provide ONLY the JSON output."
        )
        
        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            raise Exception(f"Error generating more dashboard code: {str(e)}")
    
    def generate_single_chart_code(
        self,
        cleaned_data_summary: Dict[str, Any],
        sample_data: str,
        columns: List[str],
        chart_title: str,
        chart_type: str,
        action: str,
        user_request: str = "",
    ) -> Dict[str, Any]:
        """Generate a single chart configuration in Recharts JSON format."""
        action_instructions = {
            "regenerate": "Create a NEW chart configuration that shows similar or related insights.",
            "fix": "FIX the chart configuration: identify and correct any errors in types, keys, or data_code.",
            "verify": "VERIFY the chart configuration: ensure it correctly represents the data.",
            "custom": f"Follow the user's specific request: {user_request or 'Create an improved chart.'}",
        }
        instruction = action_instructions.get(action, action_instructions["custom"])
        
        system_instruction = "You are an expert Data Visualization Engineer. You design single Recharts-compatible JSON configurations. Return only JSON."
        
        prompt = f"""Generate a single Recharts chart configuration JSON object.
                    
        Data Summary: {json.dumps(cleaned_data_summary)}
        Columns: {columns}
        Action: {action}
        Instruction: {instruction}
        Current Chart: {chart_title} ({chart_type})
        
        The JSON must have: 'title', 'type', 'description', 'config' (xAxisKey, yAxisKeys, colors), and 'data_code' (Python code string that creates `chart_data`).
        """
        
        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            raise Exception(f"Error generating single chart: {str(e)}")
        action_instructions = {
            "regenerate": "Create a NEW chart that shows similar or related insights but with a different visualization (e.g. different chart type or different breakdown). Keep it professional and meaningful.",
            "fix": "FIX the chart: identify and correct any errors (wrong columns, wrong aggregation, styling issues). Return a single corrected chart that works with the data.",
            "verify": "VERIFY the chart: check if it correctly represents the data and fix any issues. Return a single chart that is correct and well-formatted.",
            "custom": f"Follow the user's specific request: {user_request or 'Create an improved or alternative chart.'}",
        }
        instruction = action_instructions.get(action, action_instructions["custom"])
        if action == "custom" and user_request:
            instruction = f"Follow the user's specific request: {user_request}"

        prompt = f"""Generate Python code that defines a function generate_single_chart(df) which returns ONE chart dict.

Data Summary:
{json.dumps(cleaned_data_summary, indent=2)}

Available Columns: {columns}

Sample Data (first 5 rows):
{sample_data}

Current chart context (for fix/verify/regenerate):
- Title: {chart_title}
- Type: {chart_type}

User action: {action.upper()}
Instruction: {instruction}

CRITICAL RULES:
- Define a function: def generate_single_chart(df): ... that returns ONE dict.
- The return dict MUST have exactly these keys: "title" (string), "figure" (the Plotly figure object), "type" (string like "bar", "pie").
- Use the key name "figure" not "fig". Example: return {{ "title": "My Chart", "figure": fig, "type": "bar" }}
- Use only columns from the list above. After groupby, use .reset_index(name='count') for .size(); for other aggregations use .reset_index().
- Use pandas as pd, plotly.express as px, plotly.graph_objects as go, numpy as np (already in scope).
- Create the Plotly figure in a variable (e.g. fig = px.bar(...)), then return {{ "title": "...", "figure": fig, "type": "bar" }}.
- Wrap chart creation in try/except and return the chart dict on success.

Respond with VALID PYTHON CODE ONLY (no markdown)."""

        system_instruction = "You generate minimal, executable Python code for a single Plotly chart. You return only code, no explanation."

        try:
            code = self._generate_content(system_instruction, prompt)
            
            if code.startswith("```python"):
                code = code[9:]
            elif code.startswith("```"):
                code = code[3:]
            if code.endswith("```"):
                code = code[:-3]
            return code.strip()
        except Exception as e:
            raise Exception(f"Error generating single chart code: {str(e)}")
    
    def generate_insights(self, data_summary: Dict[str, Any], charts_data: List[Dict[str, Any]]) -> List[str]:
        """Generate insights based on data and charts"""
        
        prompt = f"""Analyze the following data and charts to generate key insights.

Data Summary:
{json.dumps(data_summary, indent=2)}

Charts Data:
{json.dumps(charts_data, indent=2)}

Generate 5-10 key insights that would be valuable for business decision-making. Focus on:
- Trends and patterns
- Anomalies or outliers
- Correlations
- Key performance indicators
- Actionable recommendations

Respond in JSON format:
{{
    "insights": ["insight1", "insight2", ...]
}}"""

        system_instruction = "You are an expert BI analyst generating actionable business insights."

        try:
            result = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result).get("insights", [])
        except Exception as e:
            raise Exception(f"Error in insights generation: {str(e)}")

    def generate_report_sections(self, charts_metadata: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Generate analysis, insights, and explanations for each chart for the report view."""
        if not charts_metadata:
            return {}
        charts_list = [
            {"chart_index": i, "title": c.get("title", "Chart"), "type": c.get("type", "chart")}
            for i, c in enumerate(charts_metadata)
        ]
        prompt = f"""Generate a comprehensive, professional BI report based on the following dashboard charts and data.
        
Charts Analysis:
{json.dumps(charts_list, indent=2)}

Charts Metadata (from dashboard):
{json.dumps(charts_metadata, indent=2)}

REQUIREMENTS:
1.  **Executive Summary**: High-level overview of the most critical findings (3-5 sentences).
2.  **Key Findings**: A list of 4-6 bullet points summarizing the major trends, outliers, or patterns across the entire dataset.
3.  **Detailed Analysis**:
    - For EACH chart, provide:
        - `chart_index`: The index of the chart.
        - `analysis`: 2-3 sentences describing what the chart shows.
        - `insight`: 1-2 sentences on the business implication or "so what?".
4.  **Recommendations**: 3 actionable steps based on the data.

Respond in JSON format ONLY:
{{
    "executive_summary": "...",
    "key_findings": ["Finding 1", "Finding 2", ...],
    "recommendations": ["Rec 1", "Rec 2", ...],
    "sections": [
        {{
            "chart_index": 0,
            "analysis": "...",
            "insight": "..."
        }},
        ...
    ]
}}
"""

        system_instruction = "You are an expert BI analyst writing clear, actionable report sections for each chart. Return only valid JSON."

        try:
            result = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result)
        except Exception as e:
            raise Exception(f"Error generating report sections: {str(e)}")
