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
from urllib.parse import quote_plus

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
if "table_names" not in st.session_state:
    st.session_state.table_names = []
if "is_multi_table" not in st.session_state:
    st.session_state.is_multi_table = False
if "selected_table" not in st.session_state:
    st.session_state.selected_table = None
if "joined_table" not in st.session_state:
    st.session_state.joined_table = None
if "table_schemas" not in st.session_state:
    st.session_state.table_schemas = {}
if "join_config" not in st.session_state:
    st.session_state.join_config = []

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

def analyze_data(session_id, table_name=None):
    """Request data analysis from BI Agent"""
    try:
        payload = {"session_id": session_id}
        if table_name:
            payload["table_name"] = table_name
        response = requests.post(
            f"{API_BASE_URL}/api/analyze",
            json=payload
        )
        response.raise_for_status()
        return response.json()
    except Exception as e:
        st.error(f"Error analyzing data: {str(e)}")
        return None

def apply_cleaning(session_id, operations, table_name=None):
    """Apply cleaning operations"""
    try:
        payload = {"session_id": session_id, "operations": operations}
        if table_name:
            payload["table_name"] = table_name
        response = requests.post(
            f"{API_BASE_URL}/api/apply-cleaning",
            json=payload
        )
        response.raise_for_status()
        return response.json()
    except Exception as e:
        st.error(f"Error applying cleaning: {str(e)}")
        return None

def generate_dashboard(session_id, table_name=None):
    """Generate dashboard"""
    try:
        payload = {"session_id": session_id}
        if table_name:
            payload["table_name"] = table_name
        response = requests.post(
            f"{API_BASE_URL}/api/generate-dashboard",
            json=payload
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
            ["Data Upload", "Data Modeling", "Data Cleaning", "Dashboard", "Export"]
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
            
            # Database engine selection with icons
            db_options = {
                "🐘 PostgreSQL": "postgresql",
                "🐬 MySQL": "mysql",
                "🗄️ SQL Server": "mssql",
                "💾 SQLite": "sqlite"
            }
            
            selected_db_display = st.selectbox(
                "Select Database Engine",
                options=list(db_options.keys()),
                key="db_engine_select"
            )
            db_type = db_options[selected_db_display]
            
            # Initialize session state for SQL connection
            if "sql_connected" not in st.session_state:
                st.session_state.sql_connected = False
            if "sql_databases" not in st.session_state:
                st.session_state.sql_databases = []
            if "sql_selected_database" not in st.session_state:
                st.session_state.sql_selected_database = None
            if "sql_tables" not in st.session_state:
                st.session_state.sql_tables = []
            if "sql_selected_tables" not in st.session_state:
                st.session_state.sql_selected_tables = []
            if "sql_connection_string" not in st.session_state:
                st.session_state.sql_connection_string = None
            
            # Advanced settings toggle
            with st.expander("⚙️ Advanced Settings", expanded=False):
                use_advanced = st.checkbox("Use custom connection URL/Port", key="use_advanced_sql")
                
                if use_advanced:
                    connection_url = st.text_input(
                        "Connection URL",
                        placeholder="postgresql://user:pass@host:port or mysql+pymysql://user:pass@host:port",
                        key="advanced_connection_url"
                    )
                    if connection_url:
                        st.session_state.sql_connection_string = connection_url
                else:
                    col1, col2 = st.columns(2)
                    with col1:
                        host = st.text_input("Host", value="localhost", key="sql_host")
                        default_port = 5432 if db_type == "postgresql" else (3306 if db_type == "mysql" else (1433 if db_type == "mssql" else 5432))
                        port = st.number_input("Port", value=default_port, key="sql_port")
                    with col2:
                        username = st.text_input("Username", key="sql_username")
                        password = st.text_input("Password", type="password", key="sql_password")
                    
                    # Build connection string (update on every change)
                    # URL encode username and password to handle special characters
                    if username and password and host:
                        encoded_username = quote_plus(username)
                        encoded_password = quote_plus(password)
                        if db_type == "postgresql":
                            st.session_state.sql_connection_string = f"postgresql://{encoded_username}:{encoded_password}@{host}:{int(port)}"
                        elif db_type == "mysql":
                            st.session_state.sql_connection_string = f"mysql+pymysql://{encoded_username}:{encoded_password}@{host}:{int(port)}"
                        elif db_type == "mssql":
                            st.session_state.sql_connection_string = f"mssql+pyodbc://{encoded_username}:{encoded_password}@{host}:{int(port)}?driver=ODBC+Driver+17+for+SQL+Server"
                        elif db_type == "sqlite":
                            st.session_state.sql_connection_string = f"sqlite:///{host}"
                        else:
                            st.session_state.sql_connection_string = None
                    else:
                        # Clear connection string if fields are incomplete
                        st.session_state.sql_connection_string = None
            
            # Test connection button
            if st.button("🔌 Test Connection", type="primary", key="test_sql_connection"):
                if not st.session_state.sql_connection_string:
                    st.error("Please provide connection details first")
                elif not use_advanced and (not username or not password):
                    st.error("Please provide username and password")
                else:
                    with st.spinner("Testing connection..."):
                        try:
                            response = requests.post(
                                f"{API_BASE_URL}/api/test-sql-connection",
                                json={
                                    "connection_string": st.session_state.sql_connection_string,
                                    "db_type": db_type
                                }
                            )
                            response.raise_for_status()
                            result = response.json()
                            
                            if result.get("connected"):
                                st.success("✅ Connection successful!")
                                st.session_state.sql_connected = True
                                
                                # List databases
                                if db_type != "sqlite":
                                    try:
                                        db_response = requests.post(
                                            f"{API_BASE_URL}/api/list-databases",
                                            json={
                                                "connection_string": st.session_state.sql_connection_string,
                                                "db_type": db_type
                                            }
                                        )
                                        db_response.raise_for_status()
                                        db_result = db_response.json()
                                        st.session_state.sql_databases = db_result.get("databases", [])
                                    except Exception as e:
                                        st.error(f"Error listing databases: {str(e)}")
                                else:
                                    st.session_state.sql_databases = ["default"]
                                    st.session_state.sql_selected_database = "default"
                            else:
                                error_msg = result.get("error", "Unknown error")
                                st.error(f"❌ Connection failed")
                                st.error(f"**Error details:** {error_msg}")
                                # Show connection string (masked) for debugging
                                masked_conn = st.session_state.sql_connection_string
                                if "@" in masked_conn:
                                    # Mask password
                                    parts = masked_conn.split("@")
                                    if ":" in parts[0]:
                                        user_pass = parts[0].split("://")[1] if "://" in parts[0] else parts[0]
                                        if ":" in user_pass:
                                            user, _ = user_pass.split(":", 1)
                                            masked_conn = masked_conn.replace(user_pass, f"{user}:***")
                                with st.expander("🔍 Debug Info"):
                                    st.code(f"Connection String: {masked_conn}", language="text")
                                    st.code(f"Database Type: {db_type}", language="text")
                                st.session_state.sql_connected = False
                        except requests.exceptions.HTTPError as e:
                            st.error(f"HTTP Error: {str(e)}")
                            try:
                                error_detail = e.response.json()
                                st.error(f"Details: {error_detail}")
                            except:
                                st.error(f"Response: {e.response.text}")
                            st.session_state.sql_connected = False
                        except Exception as e:
                            st.error(f"Error testing connection: {str(e)}")
                            st.session_state.sql_connected = False
            
            # Database selection (if connected and not SQLite)
            if st.session_state.sql_connected and st.session_state.sql_databases:
                st.session_state.sql_selected_database = st.selectbox(
                    "Select Database",
                    options=st.session_state.sql_databases,
                    key="sql_database_select"
                )
                
                # List tables button
                if st.button("📋 Load Tables", key="load_tables"):
                    with st.spinner("Loading tables..."):
                        try:
                            tables_response = requests.post(
                                f"{API_BASE_URL}/api/list-tables",
                                json={
                                    "connection_string": st.session_state.sql_connection_string,
                                    "database": st.session_state.sql_selected_database,
                                    "db_type": db_type
                                }
                            )
                            tables_response.raise_for_status()
                            tables_result = tables_response.json()
                            st.session_state.sql_tables = tables_result.get("tables", [])
                            st.success(f"Found {len(st.session_state.sql_tables)} table(s)")
                        except Exception as e:
                            st.error(f"Error loading tables: {str(e)}")
            
            # Table selection (if tables are loaded)
            if st.session_state.sql_tables:
                st.session_state.sql_selected_tables = st.multiselect(
                    "Select Table(s) to Load",
                    options=st.session_state.sql_tables,
                    key="sql_tables_select"
                )
                
                # Preview selected tables
                if st.session_state.sql_selected_tables:
                    st.info(f"Selected {len(st.session_state.sql_selected_tables)} table(s): {', '.join(st.session_state.sql_selected_tables)}")
            
            # Load data button
            if st.button("📥 Load Selected Tables", type="primary", key="load_sql_data"):
                if not st.session_state.sql_connected:
                    st.error("Please test connection first")
                elif not st.session_state.sql_selected_database:
                    st.error("Please select a database")
                elif not st.session_state.sql_selected_tables:
                    st.error("Please select at least one table")
                else:
                    with st.spinner("Loading data from selected tables..."):
                        try:
                            response = requests.post(
                                f"{API_BASE_URL}/api/upload-sql",
                                json={
                                    "connection_string": st.session_state.sql_connection_string,
                                    "database": st.session_state.sql_selected_database,
                                    "tables": st.session_state.sql_selected_tables,
                                    "db_type": db_type
                                }
                            )
                            response.raise_for_status()
                            result = response.json()
                            
                            if result:
                                st.session_state.session_id = result["session_id"]
                                st.session_state.is_multi_table = result.get("is_multi_table", False)
                                
                                # Store connection info for later use (for schema loading)
                                if "sql_connection_string" in st.session_state:
                                    st.session_state.modeling_connection_string = st.session_state.sql_connection_string
                                    st.session_state.modeling_database = st.session_state.sql_selected_database
                                    st.session_state.modeling_db_type = db_type
                                
                                if st.session_state.is_multi_table:
                                    # Multi-table response
                                    st.session_state.table_names = result.get("table_names", [])
                                    st.session_state.data_loaded = True
                                    st.success(f"✅ {len(st.session_state.table_names)} table(s) loaded successfully!")
                                    
                                    # Display summary for each table
                                    tables_data = result.get("tables", {})
                                    for table_name, table_info in tables_data.items():
                                        with st.expander(f"📊 Table: {table_name}", expanded=False):
                                            st.subheader(f"Data Summary - {table_name}")
                                            display_data_summary(table_info["summary"])
                                            
                                            st.subheader(f"Sample Data (First 5 rows) - {table_name}")
                                            sample_data = table_info.get("sample_data", [])
                                            if sample_data:
                                                sample_df = pd.DataFrame(sample_data)
                                                st.dataframe(sample_df, use_container_width=True)
                                else:
                                    # Single table response
                                    st.session_state.data_summary = result["summary"]
                                    st.session_state.data_loaded = True
                                    st.success("✅ Data loaded successfully!")
                                    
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
            
            # Legacy SQL query option (collapsible)
            with st.expander("📝 Or Enter SQL Query (Legacy)", expanded=False):
                sql_query = st.text_area("SQL Query", height=150, placeholder="SELECT * FROM table_name LIMIT 1000;")
                
                if st.button("Execute Query and Load Data", key="upload_sql_legacy"):
                    if not sql_query:
                        st.error("Please enter a SQL query")
                    elif not st.session_state.sql_connection_string:
                        st.error("Please provide connection details first")
                    else:
                        try:
                            # For SQLite, we need to add database to connection string
                            if db_type == "sqlite":
                                connection_string = st.session_state.sql_connection_string
                            else:
                                # Add database to connection string
                                if st.session_state.sql_selected_database:
                                    if db_type == "postgresql":
                                        connection_string = f"{st.session_state.sql_connection_string}/{st.session_state.sql_selected_database}"
                                    elif db_type == "mysql":
                                        connection_string = f"{st.session_state.sql_connection_string}/{st.session_state.sql_selected_database}"
                                    else:
                                        connection_string = st.session_state.sql_connection_string
                                else:
                                    connection_string = st.session_state.sql_connection_string
                            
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
            if st.session_state.is_multi_table and len(st.session_state.table_names) > 1:
                st.success("✅ Data loaded! Proceed to 'Data Modeling' page to join tables or 'Data Cleaning' page to work with individual tables.")
            else:
                st.success("✅ Data loaded! Proceed to 'Data Cleaning' page.")
    
    # Page 2: Data Modeling (for joining tables)
    elif page == "Data Modeling":
        st.header("🔗 Data Modeling - Join Tables")
        
        if not st.session_state.data_loaded:
            st.warning("Please upload data first!")
            return
        
        if not st.session_state.is_multi_table or len(st.session_state.table_names) < 2:
            st.info("ℹ️ Data Modeling is only available when you have loaded 2 or more tables from SQL.")
            st.info("You can proceed directly to 'Data Cleaning' page.")
            return
        
        st.info(f"📊 You have {len(st.session_state.table_names)} table(s) loaded: {', '.join(st.session_state.table_names)}")
        
        # Option 1: Work with individual tables
        st.subheader("Option 1: Work with Individual Tables")
        st.write("If you want to analyze tables separately, proceed to 'Data Cleaning' page.")
        
        # Option 2: Join tables
        st.subheader("Option 2: Join Tables")
        st.write("Join your tables to create a unified dataset for analysis.")
        
        # Load table schemas
        if st.button("📋 Load Table Schemas", key="load_schemas"):
            with st.spinner("Loading table schemas..."):
                try:
                    # Use stored connection info
                    connection_string = st.session_state.get("modeling_connection_string") or st.session_state.get("sql_connection_string")
                    database = st.session_state.get("modeling_database") or st.session_state.get("sql_selected_database")
                    db_type = st.session_state.get("modeling_db_type", "postgresql")
                    
                    if connection_string and database:
                        schemas = {}
                        for table_name in st.session_state.table_names:
                            response = requests.post(
                                f"{API_BASE_URL}/api/get-table-schema",
                                json={
                                    "connection_string": connection_string,
                                    "database": database,
                                    "table_name": table_name,
                                    "db_type": db_type
                                }
                            )
                            response.raise_for_status()
                            result = response.json()
                            schemas[table_name] = result["schema"]
                        st.session_state.table_schemas = schemas
                        st.success("✅ Table schemas loaded!")
                    else:
                        st.error("Connection information not available. Please reload your data from SQL.")
                except Exception as e:
                    st.error(f"Error loading schemas: {str(e)}")
        
        # Display schemas
        if st.session_state.table_schemas:
            for table_name, schema in st.session_state.table_schemas.items():
                with st.expander(f"📋 Schema: {table_name}"):
                    schema_df = pd.DataFrame(list(schema.items()), columns=["Column", "Type"])
                    st.dataframe(schema_df, use_container_width=True)
        
        # Join configuration
        st.subheader("Configure Joins")
        
        # Initialize join config if empty
        if not st.session_state.join_config:
            st.session_state.join_config = []
        
        # Add join operation
        if st.button("➕ Add Join Operation", key="add_join"):
            if len(st.session_state.join_config) < len(st.session_state.table_names) - 1:
                st.session_state.join_config.append({
                    "left_table": st.session_state.table_names[0],
                    "right_table": st.session_state.table_names[1] if len(st.session_state.table_names) > 1 else st.session_state.table_names[0],
                    "left_key": "",
                    "right_key": "",
                    "join_type": "inner"
                })
            else:
                st.warning("Maximum number of joins reached for the number of tables.")
        
        # Display and edit join operations
        if st.session_state.join_config:
            for i in range(len(st.session_state.join_config)):
                join_op = st.session_state.join_config[i]
                with st.expander(f"Join {i+1}: {join_op.get('left_table', 'Table 1')} ⟕ {join_op.get('right_table', 'Table 2')}", expanded=True):
                    col1, col2 = st.columns(2)
                    
                    with col1:
                        left_table_idx = st.session_state.table_names.index(join_op.get("left_table", st.session_state.table_names[0])) if join_op.get("left_table") in st.session_state.table_names else 0
                        left_table = st.selectbox(
                            "Left Table",
                            options=st.session_state.table_names,
                            index=left_table_idx,
                            key=f"left_table_{i}"
                        )
                        if st.session_state.table_schemas.get(left_table):
                            left_keys = list(st.session_state.table_schemas[left_table].keys())
                            left_key_idx = left_keys.index(join_op.get("left_key", left_keys[0])) if join_op.get("left_key") in left_keys else 0
                            left_key = st.selectbox(
                                "Left Join Key",
                                options=left_keys,
                                index=left_key_idx,
                                key=f"left_key_{i}"
                            )
                        else:
                            left_key = st.text_input("Left Join Key", value=join_op.get("left_key", ""), key=f"left_key_{i}")
                    
                    with col2:
                        right_table_idx = st.session_state.table_names.index(join_op.get("right_table", st.session_state.table_names[1] if len(st.session_state.table_names) > 1 else st.session_state.table_names[0])) if join_op.get("right_table") in st.session_state.table_names else (1 if len(st.session_state.table_names) > 1 else 0)
                        right_table = st.selectbox(
                            "Right Table",
                            options=st.session_state.table_names,
                            index=right_table_idx,
                            key=f"right_table_{i}"
                        )
                        if st.session_state.table_schemas.get(right_table):
                            right_keys = list(st.session_state.table_schemas[right_table].keys())
                            right_key_idx = right_keys.index(join_op.get("right_key", right_keys[0])) if join_op.get("right_key") in right_keys else 0
                            right_key = st.selectbox(
                                "Right Join Key",
                                options=right_keys,
                                index=right_key_idx,
                                key=f"right_key_{i}"
                            )
                        else:
                            right_key = st.text_input("Right Join Key", value=join_op.get("right_key", ""), key=f"right_key_{i}")
                    
                    join_type_idx = ["inner", "left", "right", "outer"].index(join_op.get("join_type", "inner"))
                    join_type = st.selectbox(
                        "Join Type",
                        options=["inner", "left", "right", "outer"],
                        index=join_type_idx,
                        key=f"join_type_{i}",
                        help="Inner: Only matching rows, Left: All left + matching right, Right: All right + matching left, Outer: All rows from both"
                    )
                    
                    # Auto-update join config (Streamlit widgets update session state automatically)
                    st.session_state.join_config[i] = {
                        "left_table": left_table,
                        "right_table": right_table,
                        "left_key": left_key,
                        "right_key": right_key,
                        "join_type": join_type
                    }
                    
                    if st.button("🗑️ Remove Join", key=f"remove_join_{i}"):
                        st.session_state.join_config.pop(i)
                        st.rerun()
        
        # Execute join
        if st.session_state.join_config:
            # Collect current join config values from session state
            final_join_config = []
            for i in range(len(st.session_state.join_config)):
                # Get current values from session state (Streamlit widgets update session state)
                left_table = st.session_state.get(f"left_table_{i}", st.session_state.join_config[i].get("left_table"))
                right_table = st.session_state.get(f"right_table_{i}", st.session_state.join_config[i].get("right_table"))
                left_key = st.session_state.get(f"left_key_{i}", st.session_state.join_config[i].get("left_key"))
                right_key = st.session_state.get(f"right_key_{i}", st.session_state.join_config[i].get("right_key"))
                join_type = st.session_state.get(f"join_type_{i}", st.session_state.join_config[i].get("join_type"))
                
                final_join_config.append({
                    "left_table": left_table,
                    "right_table": right_table,
                    "left_key": left_key,
                    "right_key": right_key,
                    "join_type": join_type
                })
            
            if st.button("🔗 Execute Join", type="primary", key="execute_join"):
                # Validate join config
                valid = True
                for join_op in final_join_config:
                    if not join_op.get("left_key") or not join_op.get("right_key"):
                        st.error("Please specify join keys for all join operations")
                        valid = False
                        break
                
                if valid:
                    with st.spinner("Joining tables..."):
                        try:
                            response = requests.post(
                                f"{API_BASE_URL}/api/join-tables",
                                json={
                                    "session_id": st.session_state.session_id,
                                    "join_config": final_join_config
                                }
                            )
                            response.raise_for_status()
                            result = response.json()
                            
                            if result:
                                st.session_state.joined_table = result
                                st.success("✅ Tables joined successfully!")
                                
                                # Display summary
                                st.subheader("Joined Table Summary")
                                display_data_summary(result["summary"])
                                
                                # Display sample data
                                st.subheader("Sample Data (First 5 rows)")
                                sample_data = result.get("sample_data", [])
                                if sample_data:
                                    sample_df = pd.DataFrame(sample_data)
                                    st.dataframe(sample_df, use_container_width=True)
                                
                                # Update session to include joined table
                                if "joined_table" not in st.session_state.table_names:
                                    st.session_state.table_names.append("joined_table")
                                st.session_state.is_multi_table = True
                        except Exception as e:
                            st.error(f"Error joining tables: {str(e)}")
        
        if st.session_state.joined_table:
            st.success("✅ Joined table created! You can now proceed to 'Data Cleaning' page to analyze the joined data.")
            st.info("💡 Note: When cleaning/analyzing, select 'joined_table' from the table dropdown.")
    
    # Page 3: Data Cleaning
    elif page == "Data Cleaning":
        st.header("🧹 Data Cleaning")
        
        if not st.session_state.data_loaded:
            st.warning("Please upload data first!")
            return
        
        # Table selection for multi-table sessions
        if st.session_state.is_multi_table and st.session_state.table_names:
            st.session_state.selected_table = st.selectbox(
                "Select Table to Analyze",
                options=st.session_state.table_names,
                key="cleaning_table_select"
            )
            st.info(f"📊 Working with table: **{st.session_state.selected_table}**")
        
        if st.button("Analyze Data with BI Agent", type="primary"):
            with st.spinner("BI Agent is analyzing your data..."):
                result = analyze_data(
                    st.session_state.session_id,
                    st.session_state.selected_table if st.session_state.is_multi_table else None
                )
                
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
                        result = apply_cleaning(
                            st.session_state.session_id,
                            selected_operations,
                            st.session_state.selected_table if st.session_state.is_multi_table else None
                        )
                        
                        if result:
                            st.session_state.cleaned_data = result
                            st.success("Data cleaned successfully!")
                            
                            # Show comparison
                            col1, col2 = st.columns(2)
                            with col1:
                                if st.session_state.is_multi_table:
                                    st.metric("Table", result.get("table_name", "N/A"))
                                else:
                                    st.metric("Original Rows", st.session_state.data_summary.get("shape", [0])[0] if st.session_state.data_summary else 0)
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
        
        # Table selection for multi-table sessions
        if st.session_state.is_multi_table and st.session_state.table_names:
            st.session_state.selected_table = st.selectbox(
                "Select Table to Visualize",
                options=st.session_state.table_names,
                key="dashboard_table_select"
            )
            st.info(f"📊 Generating dashboard for table: **{st.session_state.selected_table}**")
        
        if st.button("Generate Dashboard", type="primary"):
            with st.spinner("BI Agent is generating your dashboard... This may take a minute."):
                result = generate_dashboard(
                    st.session_state.session_id,
                    st.session_state.selected_table if st.session_state.is_multi_table else None
                )
                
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

