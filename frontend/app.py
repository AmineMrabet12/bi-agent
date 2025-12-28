import streamlit as st
import pandas as pd
import requests
import json
import plotly.graph_objects as go
import plotly.express as px
from io import StringIO
import base64
import sys
import os

# Add backend to path for imports
sys.path.append(os.path.join(os.path.dirname(__file__), '..'))

# Configuration
API_BASE_URL = "http://localhost:8000"

# Page configuration
st.set_page_config(
    page_title="BI Agent Dashboard",
    page_icon="📊",
    layout="wide",
    initial_sidebar_state="expanded"
)

# Initialize session state
if "session_id" not in st.session_state:
    st.session_state.session_id = None
if "data_loaded" not in st.session_state:
    st.session_state.data_loaded = False
if "cleaning_proposal" not in st.session_state:
    st.session_state.cleaning_proposal = None
if "cleaned_data" not in st.session_state:
    st.session_state.cleaned_data = None
if "dashboard" not in st.session_state:
    st.session_state.dashboard = None

def upload_file_to_api(file):
    """Upload file to FastAPI backend"""
    try:
        files = {"file": (file.name, file.getvalue(), file.type)}
        response = requests.post(f"{API_BASE_URL}/api/upload", files=files)
        response.raise_for_status()
        return response.json()
    except Exception as e:
        st.error(f"Error uploading file: {str(e)}")
        return None

def analyze_data(session_id):
    """Request data analysis from BI Agent"""
    try:
        response = requests.post(
            f"{API_BASE_URL}/api/analyze",
            json={"session_id": session_id}
        )
        response.raise_for_status()
        return response.json()
    except Exception as e:
        st.error(f"Error analyzing data: {str(e)}")
        return None

def apply_cleaning(session_id, operations):
    """Apply cleaning operations"""
    try:
        response = requests.post(
            f"{API_BASE_URL}/api/apply-cleaning",
            json={"session_id": session_id, "operations": operations}
        )
        response.raise_for_status()
        return response.json()
    except Exception as e:
        st.error(f"Error applying cleaning: {str(e)}")
        return None

def generate_dashboard(session_id):
    """Generate dashboard"""
    try:
        response = requests.post(
            f"{API_BASE_URL}/api/generate-dashboard",
            json={"session_id": session_id}
        )
        response.raise_for_status()
        return response.json()
    except requests.exceptions.HTTPError as e:
        error_msg = f"HTTP Error {e.response.status_code}: {e.response.text}"
        st.error(f"Error generating dashboard: {error_msg}")
        if e.response.status_code == 405:
            st.warning("Method not allowed. Please check if the backend endpoint is correct.")
        return None
    except Exception as e:
        st.error(f"Error generating dashboard: {str(e)}")
        return None

def display_data_summary(summary):
    """Display data summary in a nice format"""
    col1, col2, col3, col4 = st.columns(4)
    
    with col1:
        st.metric("Rows", summary["shape"][0])
    with col2:
        st.metric("Columns", summary["shape"][1])
    with col3:
        st.metric("Missing Values", sum(summary["missing_values"].values()))
    with col4:
        st.metric("Duplicates", summary["duplicates"])
    
    # Missing values breakdown
    if sum(summary["missing_values"].values()) > 0:
        st.subheader("Missing Values by Column")
        missing_df = pd.DataFrame({
            "Column": list(summary["missing_values"].keys()),
            "Missing Count": list(summary["missing_values"].values()),
            "Missing %": list(summary["missing_percentage"].values())
        })
        st.dataframe(missing_df[missing_df["Missing Count"] > 0], use_container_width=True)

def main():
    st.title("📊 BI Agent - Intelligent Dashboard Generator")
    st.markdown("Upload your data and let AI analyze, clean, and create beautiful dashboards!")
    
    # Sidebar
    with st.sidebar:
        st.header("Navigation")
        page = st.radio(
            "Select Page",
            ["Data Upload", "Data Cleaning", "Dashboard", "Export"]
        )
    
    # Page 1: Data Upload
    if page == "Data Upload":
        st.header("📁 Upload Your Data")
        
        # Tabs for different data sources
        tab1, tab2 = st.tabs(["File Upload", "SQL Database"])
        
        with tab1:
            uploaded_file = st.file_uploader(
                "Choose a file",
                type=["csv", "xlsx", "xls"],
                help="Upload CSV or Excel files"
            )
            
            if uploaded_file is not None:
                if st.button("Upload and Analyze", type="primary", key="upload_file"):
                    with st.spinner("Uploading and processing data..."):
                        result = upload_file_to_api(uploaded_file)
                        
                        if result:
                            st.session_state.session_id = result["session_id"]
                            st.session_state.data_summary = result["summary"]
                            st.session_state.data_loaded = True
                            st.success("Data uploaded successfully!")
                            
                            # Display summary
                            st.subheader("Data Summary")
                            display_data_summary(result["summary"])
                            
                            # Display sample data
                            st.subheader("Sample Data (First 5 rows)")
                            sample_data = result.get("sample_data", [])
                            if sample_data:
                                sample_df = pd.DataFrame(sample_data)
                                st.dataframe(sample_df, use_container_width=True)
                            else:
                                st.info("Sample data preview not available")
        
        with tab2:
            st.subheader("Connect to SQL Database")
            db_type = st.selectbox("Database Type", ["PostgreSQL", "MySQL", "SQLite"])
            
            col1, col2 = st.columns(2)
            with col1:
                host = st.text_input("Host", value="localhost")
                port = st.number_input("Port", value=5432 if db_type == "PostgreSQL" else 3306)
                database = st.text_input("Database Name")
            with col2:
                username = st.text_input("Username")
                password = st.text_input("Password", type="password")
            
            sql_query = st.text_area("SQL Query", height=150, placeholder="SELECT * FROM table_name LIMIT 1000;")
            
            if st.button("Execute Query and Load Data", type="primary", key="upload_sql"):
                if not sql_query:
                    st.error("Please enter a SQL query")
                else:
                    try:
                        # Create connection string
                        if db_type == "PostgreSQL":
                            connection_string = f"postgresql://{username}:{password}@{host}:{int(port)}/{database}"
                        elif db_type == "MySQL":
                            connection_string = f"mysql+pymysql://{username}:{password}@{host}:{int(port)}/{database}"
                        elif db_type == "SQLite":
                            connection_string = f"sqlite:///{database}"
                        
                        with st.spinner("Executing query and processing data..."):
                            response = requests.post(
                                f"{API_BASE_URL}/api/upload-sql",
                                json={
                                    "query": sql_query,
                                    "connection_string": connection_string
                                }
                            )
                            response.raise_for_status()
                            result = response.json()
                            
                            if result:
                                st.session_state.session_id = result["session_id"]
                                st.session_state.data_summary = result["summary"]
                                st.session_state.data_loaded = True
                                st.success("Data loaded successfully!")
                                
                                # Display summary
                                st.subheader("Data Summary")
                                display_data_summary(result["summary"])
                                
                                # Display sample data
                                st.subheader("Sample Data (First 5 rows)")
                                sample_data = result.get("sample_data", [])
                                if sample_data:
                                    sample_df = pd.DataFrame(sample_data)
                                    st.dataframe(sample_df, use_container_width=True)
                    except Exception as e:
                        st.error(f"Error loading data from SQL: {str(e)}")
        
        if st.session_state.data_loaded:
            st.success("✅ Data loaded! Proceed to 'Data Cleaning' page.")
    
    # Page 2: Data Cleaning
    elif page == "Data Cleaning":
        st.header("🧹 Data Cleaning")
        
        if not st.session_state.data_loaded:
            st.warning("Please upload data first!")
            return
        
        if st.button("Analyze Data with BI Agent", type="primary"):
            with st.spinner("BI Agent is analyzing your data..."):
                result = analyze_data(st.session_state.session_id)
                
                if result:
                    st.session_state.cleaning_proposal = result["proposal"]
                    st.success("Analysis complete!")
        
        if st.session_state.cleaning_proposal:
            proposal = st.session_state.cleaning_proposal
            
            st.subheader("🤖 BI Agent's Cleaning Recommendations")
            st.info(proposal.get("reasoning", "No reasoning provided"))
            st.markdown(f"**Expected Impact:** {proposal.get('expected_impact', 'N/A')}")
            
            st.subheader("Proposed Operations")
            
            # Display operations
            operations = proposal.get("operations", [])
            selected_operations = []
            
            for i, op in enumerate(operations):
                with st.expander(f"Operation {i+1}: {op.get('operation_type', 'Unknown')}"):
                    st.write(f"**Description:** {op.get('description', 'N/A')}")
                    st.write(f"**Columns Affected:** {', '.join(op.get('columns_affected', []))}")
                    st.write(f"**Parameters:** {json.dumps(op.get('parameters', {}), indent=2)}")
                    
                    # Checkbox to include/exclude operation
                    include = st.checkbox(f"Include this operation", value=True, key=f"op_{i}")
                    if include:
                        selected_operations.append(op)
            
            if st.button("Apply Selected Cleaning Operations", type="primary"):
                if selected_operations:
                    with st.spinner("Applying cleaning operations..."):
                        result = apply_cleaning(st.session_state.session_id, selected_operations)
                        
                        if result:
                            st.session_state.cleaned_data = result
                            st.success("Data cleaned successfully!")
                            
                            # Show comparison
                            col1, col2 = st.columns(2)
                            with col1:
                                st.metric("Original Rows", st.session_state.data_summary["shape"][0])
                            with col2:
                                st.metric("Cleaned Rows", result["shape"][0])
                else:
                    st.warning("Please select at least one operation to apply.")
        
        if st.session_state.cleaned_data:
            st.success("✅ Data cleaned! Proceed to 'Dashboard' page.")
    
    # Page 3: Dashboard
    elif page == "Dashboard":
        st.header("📈 Dashboard Generation")
        
        # Check if we have cleaned data
        if not st.session_state.cleaned_data:
            st.warning("⚠️ Please clean your data first!")
            st.info("Go to the 'Data Cleaning' page, analyze your data, and apply the cleaning operations before generating a dashboard.")
            return
        
        # Verify session_id exists
        if not st.session_state.session_id:
            st.error("❌ Session ID is missing. Please upload your data again.")
            return
        
        st.info(f"📋 Session ID: {st.session_state.session_id[:8]}...")
        st.info(f"✅ Cleaned data ready: {st.session_state.cleaned_data.get('shape', 'Unknown')} rows")
        
        if st.button("Generate Dashboard", type="primary"):
            with st.spinner("BI Agent is generating your dashboard... This may take a minute."):
                result = generate_dashboard(st.session_state.session_id)
                
                if result:
                    charts = result.get("charts", [])
                    if charts:
                        st.session_state.dashboard = result
                        st.success(f"Dashboard generated successfully! {len(charts)} chart(s) created.")
                    else:
                        st.error("Dashboard code executed but returned no charts.")
                        if result.get("code"):
                            with st.expander("🔍 View Generated Code"):
                                st.code(result.get("code", ""), language="python")
                        st.session_state.dashboard = result  # Store anyway to show code
                else:
                    st.error("Failed to generate dashboard. Please check the error message above and ensure your OpenAI API key is valid.")
        
        if st.session_state.dashboard:
            dashboard = st.session_state.dashboard
            
            # Display insights
            insights = dashboard.get("insights", [])
            if insights:
                st.subheader("💡 Key Insights")
                for insight in insights:
                    st.info(f"• {insight}")
            
            # Show generated code (collapsible)
            if dashboard.get("code"):
                with st.expander("🔍 View Generated Dashboard Code"):
                    st.code(dashboard.get("code", ""), language="python")
                    st.caption("This code was generated by the BI Agent to create the dashboard visualizations.")
            
            # Display charts
            charts = dashboard.get("charts", [])
            if charts:
                st.subheader("📊 Visualizations")
                for i, chart in enumerate(charts):
                    st.markdown(f"### {chart.get('title', f'Chart {i+1}')}")
                    
                    # Reconstruct Plotly figure from dict
                    try:
                        fig_dict = chart.get("figure", {})
                        if fig_dict:
                            fig = go.Figure(fig_dict)
                            st.plotly_chart(fig, use_container_width=True)
                        else:
                            st.warning("Chart figure data is missing")
                    except Exception as e:
                        st.error(f"Error displaying chart: {str(e)}")
                        st.json(chart)
            else:
                st.warning("No charts to display. The generated code may not have produced any charts.")
    
    # Page 4: Export
    elif page == "Export":
        st.header("💾 Export Dashboard")
        
        if not st.session_state.dashboard:
            st.warning("Please generate a dashboard first!")
            return
        
        dashboard = st.session_state.dashboard
        
        # Export options
        col1, col2, col3 = st.columns(3)
        
        with col1:
            st.subheader("Export Dashboard")
            dashboard_json = json.dumps(dashboard, indent=2, default=str)
            st.download_button(
                label="Download Dashboard as JSON",
                data=dashboard_json,
                file_name="dashboard.json",
                mime="application/json"
            )
        
        with col2:
            st.subheader("Export Generated Code")
            if dashboard.get("code"):
                st.download_button(
                    label="Download Python Code",
                    data=dashboard.get("code", ""),
                    file_name="dashboard_code.py",
                    mime="text/x-python"
                )
            else:
                st.info("No code available")
        
        with col3:
            st.subheader("Export Cleaned Data")
            if st.session_state.cleaned_data:
                if st.button("Download Cleaned Data as CSV"):
                    # Get cleaned data from API
                    try:
                        response = requests.get(
                            f"{API_BASE_URL}/api/data/{st.session_state.session_id}",
                            params={"cleaned": True}
                        )
                        if response.status_code == 200:
                            data = response.json()
                            df = pd.DataFrame(data["dataframe"])
                            csv = df.to_csv(index=False)
                            st.download_button(
                                label="Download CSV",
                                data=csv,
                                file_name="cleaned_data.csv",
                                mime="text/csv"
                            )
                    except Exception as e:
                        st.error(f"Error exporting data: {str(e)}")
        
        # Display dashboard summary
        st.subheader("Dashboard Summary")
        st.json({
            "charts_count": len(dashboard.get("charts", [])),
            "insights_count": len(dashboard.get("insights", [])),
            "config": dashboard.get("config", {})
        })

if __name__ == "__main__":
    main()

