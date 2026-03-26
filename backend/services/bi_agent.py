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

    def analyze_data(self, data_summary: Dict[str, Any], sample_data: str, user_request: str = "", is_cleaned_data: bool = False, data_dictionary: Dict[str, Any] = None, language: str = "en") -> Dict[str, Any]:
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
        
        dictionary_context = ""
        if data_dictionary:
            dictionary_context = f"""
USER CONFIRMED DATA DICTIONARY:
{json.dumps(data_dictionary, indent=2)}
Use this context to better understand the true meaning of the columns.
"""
        
        prompt = f"""Analyze the following data summary and suggest data cleaning operations.

{data_context}
{cleaned_data_context}
{dictionary_context}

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
6. ELIMINATE ALL MISSING VALUES: You MUST suggest `fill_missing` for EVERY column that currently has missing values. To guarantee success, aggressively use `"method": "value"` and set `"value": 0` (or `"Unknown"` for text columns) to ensure absolutely zero missing values remain.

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
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: YOU MUST RESPOND EXCLUSIVELY IN FRENCH. TRANSLATE ALL OUTPUT, EXPLANATIONS, AND REASONING TO FRENCH."

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            raise Exception(f"Error in BI Agent analysis: {str(e)}")
    
    def generate_data_dictionary(self, data_summary: Dict[str, Any], sample_data: str, columns: List[str], language: str = "en") -> Dict[str, Any]:
        """Generate a data dictionary explaining the dataset and its columns."""
        system_instruction = "You are an expert Data Analyst and Domain Expert. Your task is to infer the semantic meaning of dataset columns and provide an overall description of the dataset."
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: YOU MUST RESPOND EXCLUSIVELY IN FRENCH. TRANSLATE ALL DESCRIPTIONS TO FRENCH."
        
        prompt = f"""Analyze the following data summary, available columns, and sample data to generate a Data Dictionary.
        
Data Summary:
{json.dumps(data_summary, indent=2)}

Available Columns:
{columns}

Sample Data (first 5 rows):
{sample_data}

REQUIREMENTS:
1. Provide a concise 'overall_description' explaining what this dataset likely represents (e.g., 'E-commerce sales transactions including customer and product details').
2. Provide a 'column_descriptions' dictionary mapping each column name to a clear, concise description of what the column likely contains, its potential unit, and context.

Respond ONLY in JSON format:
{{
    "overall_description": "A comprehensive summary of the dataset's purpose.",
    "column_descriptions": {{
        "column1": "Description for column 1...",
        "column2": "Description for column 2..."
    }}
}}"""
        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            raise Exception(f"Error generating data dictionary: {str(e)}")

    def generate_dashboard_code(self, cleaned_data_summary: Dict[str, Any], sample_data: str, columns: List[str], data_dictionary: Dict[str, Any] = None, user_request: str = "", language: str = "en") -> Dict[str, Any]:
        """Generate JSON dashboard configuration based on data"""
        
        system_instruction = "You are a World-Class Data Visualization Expert. You design modern, interactive Plotly dashboards. Your code must be robust and handle data issues gracefully."
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ALL TEXT VISIBLE TO THE USER MUST BE IN FRENCH. This includes 'title', 'description', axis labels, hover texts, and legends in the Plotly code."
        
        dictionary_context = ""
        if data_dictionary:
            dictionary_context = f"USER CONFIRMED DATA DICTIONARY:\\n{json.dumps(data_dictionary, indent=2)}\\nUse this to understand the columns perfectly.\\n\\n"
            
        user_request_context = ""
        if user_request:
            user_request_context = f"USER SPECIFIC REQUEST:\\n{user_request}\\nEnsure the dashboard strongly caters to this request.\\n\\n"
            
        prompt = (
            "Analyze the following data and generate a comprehensive dashboard configuration in JSON format using Plotly.\n"
            "The dashboard should contain 12-15 diverse, meaningful charts that tell a story about the data.\n\n"
            f"{dictionary_context}"
            f"{user_request_context}"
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
            "   - 'title': **Business-First Title** (e.g., 'Revenue Trend').\n"
            "   - 'type': 'plotly'\n"
            "   - 'description': short explanation of the business insight\n"
            "   - 'data_code': Python code snippet that creates a Plotly figure `fig` using `plotly.express` (px) or `plotly.graph_objects` (go).\n"
            "     The code MUST end by assigning `chart_data = json.loads(fig.to_json())`.\n"
            "     Example: \n"
            "     ```python\n"
            "     import plotly.express as px\n"
            "     import json\n"
            "     fig = px.bar(df, x='Category', y='Sales', title='Sales by Category')\n"
            "     chart_data = json.loads(fig.to_json())\n"
            "     ```\n\n"
            "CRITICAL DESIGN RULES (Must Follow):\n"
            "1. **Sorting**: Sort time-series by date, categorical by value (descending).\n"
            "2. **Styling**: Use a modern template (e.g., `template='plotly_white'`). Ensure clean layouts.\n"
            "3. **KPIs**: For single number cards, use `go.Indicator`. `chart_data` should contain the serialized figure.\n"
            "4. **Donut/Pie**: Use `px.pie(..., hole=0.4)` for Donut charts. Limit slices.\n"
            "5. **Variety**: Use Bar, Line, Area, Pie, Scatter, Box, Violin, Treemap, Sunburst etc.\n\n"
            "Provide ONLY the JSON output in this format: {\"charts\": [...]}"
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
        data_dictionary: Dict[str, Any] = None,
        language: str = "en"
    ) -> Dict[str, Any]:
        """Generate JSON configuration for data quality visualizations (Plotly format)."""
        # Analyze data summary to determine which charts are relevant
        has_missing = False
        try:
            missing_vals = data_summary.get("missing_values", {})
            total_missing = sum(missing_vals.values()) if isinstance(missing_vals, dict) else 0
            has_missing = total_missing > 0
        except:
            pass

        has_duplicates = False
        try:
            has_duplicates = int(data_summary.get("duplicates", 0)) > 0
        except:
            pass

        # Build dynamic requirements
        required_charts = []
        
        # 1. Missing Values
        if has_missing:
            required_charts.append("1. Missing Values by Column: Bar chart showing % missing per column (Professional & Clean).")
        
        # 2. Duplicates
        if has_duplicates:
            required_charts.append("2. Duplicate Records: Pie chart or Bar chart showing Duplicate vs Unique rows.")

        # 3. Completeness/Quality Score
        required_charts.append("3. Data Quality Radar Score: A professional radar chart combining Completeness, Uniqueness, Consistency, and Validity.")

        # 4. Distributions
        required_charts.append("4. Key Metric Distributions: Histograms (as Bar charts) for top 1-2 key numeric columns to show data spread.")

        # 5. Time Series
        required_charts.append("5. Volume over Time: Line chart showing row counts over time (ONLY if a datetime column exists).")

        required_charts_str = "\\n".join(required_charts)

        system_instruction = (
            "You are a Senior Data Visualization Expert. "
            "You design clean, professional Plotly charts. "
            "Focus on 'exec-ready' visuals: simple colors, clear titles, and no clutter. "
        )
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ALL TEXT VISIBLE TO THE USER MUST BE IN FRENCH. This includes 'title', 'description', axis labels, and generated text."

        dictionary_context = ""
        if data_dictionary:
            dictionary_context = f"USER CONFIRMED DATA DICTIONARY:\\n{json.dumps(data_dictionary, indent=2)}\\n\\n"

        prompt = (
            "Generate a JSON configuration for a set of Data Quality charts using Plotly.\\n\\n"
            f"{dictionary_context}"
            "Data Summary:\\n"
            f"{json.dumps(data_summary, indent=2)}\\n\\n"
            "Available Columns:\\n"
            f"{columns}\\n\\n"
            "Sample Data:\\n"
            f"{sample_data}\\n\\n"
            "--- REQUIRED CHARTS (Include ONLY if relevant based on data) ---\\n"
            f"{required_charts_str}\\n\\n"
            "REQUIREMENTS:\\n"
            "1. Generate a JSON object with a 'charts' key containing a list of chart objects.\\n"
            "2. Each chart object must have: 'id', 'title', 'type'='plotly', 'description', and 'data_code'.\\n"
            "3. 'data_code' MUST create a Plotly figure `fig` and assign `chart_data = json.loads(fig.to_json())`.\\n"
            "4. Styling: Use `template='plotly_white'`.\\n"
            "5. If Missing/Duplicates are 0, DO NOT generate charts for them.\\n"
            "6. For Quality Score, use a Radar chart (`px.line_polar` or `go.Scatterpolar`).\\n"
            "Provide ONLY the JSON output in this format: {{\"charts\": [...]}}"
        )

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            raise Exception(f"Error generating data quality JSON: {str(e)}")

    def generate_more_dashboard_code(
        self,
        cleaned_data_summary: Dict[str, Any],
        sample_data: str,
        columns: List[str],
        existing_chart_titles: List[str],
        data_dictionary: Dict[str, Any] = None,
        language: str = "en"
    ) -> Dict[str, Any]:
        """Generate ADDITIONAL dashboard charts in Plotly JSON format."""
        existing_titles_str = ", ".join(f'"{t}"' for t in existing_chart_titles) if existing_chart_titles else "(none yet)"
        
        system_instruction = "You are a World-Class Data Visualization Expert. You design modern Plotly charts. You create only professional, filtered, and sorted visualizations."
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ALL TEXT VISIBLE TO THE USER MUST BE IN FRENCH. This includes 'title', 'description', and chart labels in the code."
        
        dictionary_context = ""
        if data_dictionary:
            dictionary_context = f"USER CONFIRMED DATA DICTIONARY:\\n{json.dumps(data_dictionary, indent=2)}\\n\\n"

        prompt = (
            "The user already has a dashboard with these chart titles:\\n"
            f"[{existing_titles_str}]\\n\\n"
            "Based on the same cleaned data, generate a JSON configuration for 3-5 ADDITIONAL charts that are DIFFERENT from the above.\\n"
            "Do NOT duplicate existing visualizations. Choose new angles, different dimensions, and new chart types.\\n\\n"
            f"{dictionary_context}"
            "Data Summary:\\n"
            f"{json.dumps(cleaned_data_summary, indent=2)}\\n\\n"
            "Available Columns:\\n"
            f"{columns}\\n\\n"
            "Sample Data:\\n"
            f"{sample_data}\\n\\n"
            "REQUIREMENTS & RULES:\\n"
            "1. **Business-First Titles**: Concise, business-oriented titles (e.g., 'Revenue by Region').\\n"
            "2. **Strict Sorting**: Time=Asc, Value=Desc.\\n"
            "3. **Top N**: Limit high cardinality categories to Top 10.\\n"
            "4. **Format**: Each chart object must have 'id', 'title', 'type'='plotly', 'description', and 'data_code'.\\n"
            "5. **Data Code**: Python code that creates a Plotly figure `fig` and assigns `chart_data = json.loads(fig.to_json())`.\\n\\n"
            "Provide ONLY the JSON output in this format: {{\"charts\": [...]}}"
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
        data_dictionary: Dict[str, Any] = None,
        language: str = "en"
    ) -> Dict[str, Any]:
        """Generate a single chart configuration in Plotly JSON format."""
        action_instructions = {
            "regenerate": "Create a NEW chart configuration that shows similar or related insights.",
            "fix": "FIX the chart configuration: identify and correct any errors in types, keys, or data_code.",
            "verify": "VERIFY the chart configuration: ensure it correctly represents the data.",
            "custom": f"Follow the user's specific request: {user_request or 'Create an improved chart.'}",
        }
        instruction = action_instructions.get(action, action_instructions["custom"])
        
        system_instruction = "You are an expert Data Visualization Engineer. You design single Plotly chart configurations. Return only JSON."
        
        dictionary_context = ""
        if data_dictionary:
            dictionary_context = f"USER CONFIRMED DATA DICTIONARY:\\n{json.dumps(data_dictionary, indent=2)}\\n"

        prompt = f"""Generate a single Plotly chart configuration JSON object.
                    
        {dictionary_context}
        Data Summary: {json.dumps(cleaned_data_summary)}
        Columns: {columns}
        Action: {action}
        Instruction: {instruction}
        Current Chart: {chart_title} ({chart_type})
        
        The JSON must have: 'title', 'type'='plotly', 'description', and 'data_code'.
        'data_code' must be Python code that creates a Plotly figure `fig` and assigns `chart_data = json.loads(fig.to_json())`.
        Wrap chart creation in try/except and print error if fails.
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

{dictionary_context}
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
- Create the Plotly figure in a variable (e.g. fig = px.bar(...)), then return {{ "title": "...", "figure": fig, "type": "bar" }} or return {{ "title": "...", "figure": fig.to_json(), "type": "bar" }}.
- Wrap chart creation in try/except and return the chart dict on success.

Respond with VALID PYTHON CODE ONLY (no markdown)."""

        system_instruction = "You generate minimal, executable Python code for a single Plotly chart. You return only code, no explanation."
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ALL CHART TEXT (TITLES, LABELS, LEGENDS) MUST BE WRITTEN IN FRENCH."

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
    
    def generate_insights(self, data_summary: Dict[str, Any], charts_data: List[Dict[str, Any]], language: str = "en") -> List[str]:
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
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ALL INSIGHTS MUST BE WRITTEN IN FRENCH."

        try:
            result = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result).get("insights", [])
        except Exception as e:
            raise Exception(f"Error in insights generation: {str(e)}")

    def generate_report_sections(self, charts_metadata: List[Dict[str, Any]], language: str = "en") -> Dict[str, Any]:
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
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ENTIRE REPORT MUST BE WRITTEN IN FRENCH."

        try:
            result = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result)
        except Exception as e:
            raise Exception(f"Error generating report sections: {str(e)}")

    def generate_modeling_code(self, schemas: Dict[str, Dict[str, str]]) -> List[Dict[str, str]]:
        """Generate proposed joins (edges) based on table schemas."""
        
        prompt = f"""Analyze the following database schemas and propose table relationships (joins).

Schemas:
{json.dumps(schemas, indent=2)}

Task:
Identify likely Foreign Key relationships between tables based on column names and common conventions (e.g., 'user_id' in 'orders' -> 'id' in 'users').

Return a JSON list of relationship objects, where each object has:
- `left_table`: Name of the first table
- `right_table`: Name of the second table
- `left_key`: Column in left_table
- `right_key`: Column in right_table
- `join_type`: Suggested join type ('inner', 'left', 'right', 'outer', 'full').
- `cardinality`: Suggested cardinality ('one_to_one', 'one_to_many', 'many_to_one', 'many_to_many').
- `confidence`: 'high', 'medium', 'low'

Example Output:
[
  {{ "left_table": "orders", "right_table": "users", "left_key": "user_id", "right_key": "id", "join_type": "left", "cardinality": "many_to_one", "confidence": "high" }}
]

Only propose relationships that seem logical. If no obvious relationships exist, return an empty list.
"""
        
        system_instruction = "You are a Database Architect. You infer relationships from schemas based on naming conventions. Return only valid JSON."

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            print(f"Error generating modeling code: {str(e)}")
            return []

    def suggest_star_schema(self, schemas: Dict[str, Dict[str, str]], relationships: List[Dict[str, Any]]) -> Dict[str, Any]:
        """Propose a Star Schema (Fact vs Dimension tables) based on schemas and relationships."""
        
        prompt = f"""Analyze the following database schemas and relationships to propose a Star Schema (or Snowflake Schema) design.

Schemas:
{json.dumps(schemas, indent=2)}

Relationships:
{json.dumps(relationships, indent=2)}

Task:
Classify each table as either a 'fact' table or a 'dimension' table.
- Fact Tables: Usually contain quantitative data (metrics), transaction logs, or events. Often have foreign keys to multiple dimension tables.
- Dimension Tables: Usually contain descriptive attributes (e.g., customers, products, time).

Return a JSON object with:
- `fact_tables`: List of fact table names.
- `dimension_tables`: List of dimension table names.
- `reasoning`: Brief explanation of the classification logic.

Example Output:
{{
  "fact_tables": ["orders", "sales"],
  "dimension_tables": ["users", "products", "dates"],
  "reasoning": "Orders contains metrics and foreign keys to Users and Products..."
}}
"""
        
        system_instruction = "You are a Data Modeling Expert specializing in Data Warehousing. You identify Fact and Dimension tables."

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text)
        except Exception as e:
            print(f"Error suggesting star schema: {str(e)}")
            return {"fact_tables": [], "dimension_tables": [], "reasoning": "Failed to generate schema suggestion."}

    def suggest_tcd(self, data_summary: Dict[str, Any], columns: List[str], language: str = "en") -> List[Dict[str, Any]]:
        """Suggest Pivot Table (TCD) configurations based on data summary."""
        
        prompt = f"""Analyze the following data summary and columns to suggest 3-5 useful Pivot Table (Tableau Croisé Dynamique) configurations.

Data Summary:
{json.dumps(data_summary, indent=2)}

Available Columns:
{columns}

Task:
Suggest insightful pivot tables that an analyst would find useful.
Return a JSON object with a 'suggestions' key containing a list of objects.
Each object must have:
- `name`: A descriptive name for the pivot table (e.g., "Total Sales by Region and Year").
- `description`: Brief explanation of what it shows and why it's useful.
- `rows`: List of column names to group by on the rows (categorical or date).
- `columns`: List of column names to group by on the columns (optional, can be empty).
- `values`: List of column names to aggregate.
- `aggfunc`: The aggregation function to use ('sum', 'mean', 'count', 'min', 'max').

Example Output:
{{
  "suggestions": [
    {{
      "name": "Average Revenue by Category",
      "description": "Shows the average revenue generated for each product category.",
      "rows": ["Category"],
      "columns": [],
      "values": ["Revenue"],
      "aggfunc": "mean"
    }}
  ]
}}
"""
        
        system_instruction = "You are an expert Data Analyst specializing in creating insightful Pivot Tables."
        if language == "fr":
            system_instruction += "\n\nCRITICAL MULTILINGUAL INSTRUCTION: ALL SUGGESTIONS, TITLES, AND DESCRIPTIONS MUST BE WRITTEN IN FRENCH."

        try:
            result_text = self._generate_content(system_instruction, prompt, json_mode=True)
            return json.loads(result_text).get("suggestions", [])
        except Exception as e:
            print(f"Error suggesting TCDs: {str(e)}")
            return []

