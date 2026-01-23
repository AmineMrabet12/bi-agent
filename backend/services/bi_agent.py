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
        
        prompt = f"""You are an expert Business Intelligence Analyst. Analyze the following data summary and suggest data cleaning operations.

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
            "You are an expert Business Intelligence Dashboard Developer specializing in creating professional, "
            "visually stunning dashboards for executive presentations and data analysis.\n\n"
            "Based on the cleaned data, write Python code to create a COMPREHENSIVE, PROFESSIONAL dashboard with "
            "MULTIPLE diverse visualizations.\n\n"
            "Cleaned Data Summary:\n"
            f"{json.dumps(cleaned_data_summary, indent=2)}\n\n"
            "Available Columns:\n"
            f"{columns}\n\n"
            "Sample Data (first 5 rows):\n"
            f"{sample_data}\n\n"
            "YOUR MISSION:\n"
            "- Create a PROFESSIONAL, EXECUTIVE-READY dashboard with 12-20+ diverse, high-quality visualizations\n"
            "- Analyze the data structure deeply to identify ALL key metrics, dimensions, relationships, and insights\n"
            "- Use VARIETY: Include different chart types (bar, line, scatter, pie, heatmap, box, violin, treemap, sunburst, etc.)\n"
            "- Each chart must be MEANINGFUL, INSIGHTFUL, and tell a story\n"
            "- Apply PROFESSIONAL styling to all charts (colors, fonts, layouts, annotations)\n\n"
            "PROFESSIONAL STYLING REQUIREMENTS:\n"
            "- Use professional color palettes: Use px.colors.qualitative.Set3, px.colors.sequential.Viridis, or custom professional palettes\n"
            "- Apply consistent color schemes across related charts\n"
            "- Add professional titles with clear, descriptive names\n"
            "- Include axis labels, legends, and annotations where helpful\n"
            "- Use appropriate chart sizes and aspect ratios\n"
            "- Apply template='plotly_white' or 'plotly_dark' for clean backgrounds\n"
            "- Add hover templates with detailed information: hovertemplate='<b>%{x}</b><br>Value: %{y}<extra></extra>'\n"
            "- Use professional fonts and formatting\n"
            "- Add grid lines where appropriate for readability\n"
            "- Include data labels on key points when beneficial\n\n"
            "CHART TYPE DIVERSITY (use as many as applicable):\n"
            "- Bar charts (horizontal and vertical) for comparisons\n"
            "- Line charts for trends over time\n"
            "- Scatter plots for correlations and relationships\n"
            "- Pie/Donut charts for proportions\n"
            "- Heatmaps for correlation matrices or 2D aggregations\n"
            "- Box plots and Violin plots for distributions\n"
            "- Histograms for frequency distributions\n"
            "- Treemaps and Sunburst charts for hierarchical data\n"
            "- Funnel charts for process flows\n"
            "- Waterfall charts for cumulative effects\n"
            "- Gauge/Indicator charts for KPIs\n"
            "- Multi-trace charts combining different visualizations\n"
            "- Subplot layouts for related charts\n\n"
            "CRITICAL TECHNICAL RULES:\n"
            "- Use only these column names shown above.\n"
            "- Never use 'index' as a column; if needed, call df.reset_index().\n"
            "- After any groupby, always call .reset_index() before plotting.\n"
            "- reset_index() has no 'name' parameter for DataFrames; if you need names, rename columns after reset_index().\n"
            "- Verify column existence: if 'col' in df.columns.\n"
            "- Libraries are already imported: pandas as pd, plotly.express as px, plotly.graph_objects as go, numpy as np.\n\n"
            "DERIVED METRICS & ANALYSIS:\n"
            "- Compute comprehensive metrics: counts, percentages, rates, averages, medians, totals, growth rates, ratios\n"
            "- Calculate year-over-year, month-over-month, or period-over-period changes\n"
            "- Create segmentations and breakdowns by multiple dimensions\n"
            "- Identify top performers, outliers, and key insights\n"
            "- Calculate percentiles, quartiles, and statistical measures\n"
            "- Name metric columns clearly: count, rate, avg_value, total_amount, pct_change, etc.\n"
            "- Create time-based aggregations (daily, weekly, monthly, quarterly, yearly)\n"
            "- Build cohort analyses, retention metrics, and conversion funnels when applicable\n\n"
            "REQUIRED OUTPUT:\n"
            "- Define a function generate_charts(df) that returns a list of dicts\n"
            "- Each dict must have: title (descriptive and professional), figure (Plotly figure object), type (chart type name)\n"
            "- Generate 12-20+ meaningful, diverse charts covering different aspects of the data\n"
            "- Aim for comprehensive coverage: overview metrics, trends, distributions, correlations, segmentations, comparisons\n\n"
            "CHART QUALITY STANDARDS:\n"
            "- Each chart should answer a specific business question\n"
            "- Charts should be visually appealing and easy to interpret\n"
            "- Use appropriate chart types for the data and question\n"
            "- Include context and annotations where helpful\n"
            "- Ensure charts are interactive and informative\n"
            "- Group related charts logically (e.g., all time-series together, all categorical together)\n\n"
            "CRITICAL - AFTER GROUPBY:\n"
            "- After groupby().size().reset_index(name='count'), the result has ONLY the groupby column + 'count'.\n"
            "- For pie chart: use names=<groupby_column>, values='count'.\n"
            "- WRONG: px.pie(data, names='originalCol', values='count') if originalCol is not in data.\n"
            "- RIGHT: data = df.groupby('Contract').size().reset_index(name='count'); px.pie(data, names='Contract', values='count').\n\n"
            "EXAMPLE PROFESSIONAL CHART:\n"
            "  fig = px.bar(data, x='category', y='value', color='segment',\n"
            "               title='Professional Chart Title',\n"
            "               labels={'value': 'Value Label', 'category': 'Category Label'},\n"
            "               color_discrete_sequence=px.colors.qualitative.Set3,\n"
            "               template='plotly_white')\n"
            "  fig.update_layout(\n"
            "      font=dict(family='Arial', size=12),\n"
            "      xaxis_title='X Axis Title',\n"
            "      yaxis_title='Y Axis Title',\n"
            "      hovermode='x unified',\n"
            "      showlegend=True,\n"
            "      legend=dict(orientation='h', yanchor='bottom', y=1.02, xanchor='right', x=1)\n"
            "  )\n\n"
            "WRAP EACH CHART in try/except like this:\n"
            "  try:\n"
            "      # Your chart code here\n"
            "      fig = px.bar(...)\n"
            "      # Apply professional styling\n"
            "      fig.update_layout(...)\n"
            "      charts.append({'title': 'Professional Chart Title', 'figure': fig, 'type': 'bar'})\n"
            "  except Exception as e:\n"
            "      print(f'Chart failed: {e}')\n\n"
            "Respond with VALID PYTHON CODE ONLY (no markdown, no explanations, just code).\n"
            "Generate as many diverse, professional charts as possible (aim for 15-20+ charts).\n"
        )

        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=[
                    {"role": "system", "content": "You are an expert Business Intelligence Dashboard Developer and Python visualization specialist. You create professional, executive-ready dashboards with Plotly that are visually stunning, comprehensive, and insightful. You generate clean, executable Python code that produces 15-20+ diverse, high-quality charts with professional styling."},
                    {"role": "user", "content": prompt}
                ],
                temperature=0.7,  # Increased temperature for more creative and diverse chart generation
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

