import os
from openai import OpenAI
from typing import Dict, Any, List
import json
import pandas as pd
from dotenv import load_dotenv
import os

load_dotenv()

class BIAgent:
    """BI Agent using OpenAI API for data analysis and reasoning"""
    
    def __init__(self, api_key: str = None, model: str = "gpt-4-turbo-preview"):
        self.api_key = api_key or os.getenv("OPENAI_API_KEY")
        if not self.api_key:
            raise ValueError("OpenAI API key is required")
        self.client = OpenAI(api_key=self.api_key)
        self.model = model
    
    def analyze_data(self, data_summary: Dict[str, Any], sample_data: str) -> Dict[str, Any]:
        """Analyze data and suggest cleaning operations"""
        
        prompt = f"""You are an expert Business Intelligence Analyst. Analyze the following data summary and suggest data cleaning operations.

Data Summary:
{json.dumps(data_summary, indent=2)}

Sample Data (first 5 rows):
{sample_data}

Your task:
1. Identify data quality issues (missing values, duplicates, outliers, inconsistencies, etc.)
2. Suggest specific cleaning operations to improve data quality
3. Explain the reasoning behind each operation
4. Estimate the expected impact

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

Be specific and actionable. Only suggest operations that are clearly needed based on the data summary."""

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are an expert BI analyst specializing in data quality and cleaning."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.3,
                response_format={"type": "json_object"}
            )
            
            result = json.loads(response.choices[0].message.content)
            return result
        
        except Exception as e:
            raise Exception(f"Error in BI Agent analysis: {str(e)}")
    
    def generate_dashboard_code(self, cleaned_data_summary: Dict[str, Any], sample_data: str, columns: List[str]) -> Dict[str, Any]:
        """Generate Python code for dashboard creation based on cleaned data"""
        
        prompt = (
            "You are an expert Business Intelligence Dashboard Developer. "
            "Based on the cleaned data, write Python code to create a comprehensive dashboard.\n\n"
            "Cleaned Data Summary:\n"
            f"{json.dumps(cleaned_data_summary, indent=2)}\n\n"
            "Available Columns:\n"
            f"{columns}\n\n"
            "Sample Data (first 5 rows):\n"
            f"{sample_data}\n\n"
            "Your task:\n"
            "- Analyze the data structure and identify key metrics and dimensions.\n"
            "- Write Python code (no markdown) that builds multiple Plotly charts.\n"
            "- Each chart must be meaningful and provide insights.\n\n"
            "CRITICAL RULES:\n"
            "- Use only these column names shown above.\n"
            "- Never use 'index' as a column; if needed, call df.reset_index().\n"
            "- After any groupby, always call .reset_index() before plotting.\n"
            "- reset_index() has no 'name' parameter for DataFrames; if you need names, rename columns after reset_index().\n"
            "- Verify column existence: if 'col' in df.columns.\n"
            "- Libraries are already imported: pandas as pd, plotly.express as px, plotly.graph_objects as go, numpy as np.\n\n"
            "DERIVED METRICS (do when possible):\n"
            "- Compute counts, percentages/rates (e.g., churn_rate = churn_count / total), averages/totals by key dimensions.\n"
            "- Name metric columns clearly: count, churn_rate, avg_monthly_charges, etc.\n"
            "- Keep code concise and executable; avoid unused variables.\n\n"
            "REQUIRED OUTPUT:\n"
            "- Define a function generate_charts(df) that returns a list of dicts.\n"
            "- Each dict must have: title, figure, type.\n"
            "- Generate 5-10 meaningful charts.\n\n"
            "CRITICAL - AFTER GROUPBY:\n"
            "- After groupby().size().reset_index(name='count'), the result has ONLY the groupby column + 'count'.\n"
            "- For pie chart: use names=<groupby_column>, values='count'.\n"
            "- WRONG: px.pie(data, names='originalCol', values='count') if originalCol is not in data.\n"
            "- RIGHT: data = df.groupby('Contract').size().reset_index(name='count'); px.pie(data, names='Contract', values='count').\n\n"
            "WRAP EACH CHART in try/except like this:\n"
            "  try:\n"
            "      fig = px.bar(...)\n"
            "      charts.append({'title': 'My Chart', 'figure': fig, 'type': 'bar'})\n"
            "  except Exception as e:\n"
            "      print(f'Chart failed: {e}')\n\n"
            "Respond with VALID PYTHON CODE ONLY (no markdown).\n"
        )

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are an expert Python developer specializing in data visualization with Plotly. Generate clean, executable Python code."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.5,
            )
            
            code = response.choices[0].message.content.strip()
            
            # Remove markdown code blocks if present
            if code.startswith("```python"):
                code = code[9:]
            elif code.startswith("```"):
                code = code[3:]
            if code.endswith("```"):
                code = code[:-3]
            code = code.strip()
            
            return {
                "code": code,
                "columns": columns,
                "summary": cleaned_data_summary
            }
        
        except Exception as e:
            raise Exception(f"Error in dashboard code generation: {str(e)}")
    
    def generate_insights(self, data_summary: Dict[str, Any], charts_data: List[Dict[str, Any]]) -> List[str]:
        """Generate insights based on data and charts"""
        
        prompt = f"""You are an expert Business Intelligence Analyst. Analyze the following data and charts to generate key insights.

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

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are an expert BI analyst generating actionable business insights."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.6,
                response_format={"type": "json_object"}
            )
            
            result = json.loads(response.choices[0].message.content)
            return result.get("insights", [])
        
        except Exception as e:
            raise Exception(f"Error in insights generation: {str(e)}")

