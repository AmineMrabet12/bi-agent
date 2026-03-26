import math
import pandas as pd
import numpy as np
from typing import Dict, Any, Optional, List, Tuple
import json
from sqlalchemy import create_engine, text
import io

def convert_numpy_types(obj):
    """Recursively convert numpy types to native Python types for JSON serialization"""
    if isinstance(obj, (np.integer, np.int64, np.int32, np.int16, np.int8)):
        return int(obj)
    elif isinstance(obj, (np.floating, np.float64, np.float32, np.float16)):
        v = float(obj)
        return None if (math.isnan(v) or math.isinf(v)) else v
    elif isinstance(obj, float):
        return None if (math.isnan(obj) or math.isinf(obj)) else obj
    elif isinstance(obj, np.bool_):
        return bool(obj)
    elif isinstance(obj, np.ndarray):
        return [convert_numpy_types(item) for item in obj.tolist()]
    elif isinstance(obj, pd.Timestamp):
        return obj.isoformat() if pd.notna(obj) else None
    elif hasattr(obj, 'isoformat'):  # Handle datetime objects
        return obj.isoformat()
    elif isinstance(obj, dict):
        return {str(key): convert_numpy_types(value) for key, value in obj.items()}
    elif isinstance(obj, (list, tuple)):
        return [convert_numpy_types(item) for item in obj]
    elif pd.isna(obj):
        return None
    else:
        return obj

class DataProcessor:
    """Handles data ingestion from various sources"""
    
    @staticmethod
    def load_csv(file_path: str, **kwargs) -> pd.DataFrame:
        """Load data from CSV file"""
        return pd.read_csv(file_path, **kwargs)
    
    @staticmethod
    def load_excel(file_path: str, sheet_name: Optional[str] = None, **kwargs) -> pd.DataFrame:
        """Load data from Excel file"""
        return pd.read_excel(file_path, sheet_name=sheet_name, **kwargs)
    
    @staticmethod
    def load_sql(query: str, connection_string: str) -> pd.DataFrame:
        """Load data from SQL database"""
        engine = create_engine(connection_string)
        return pd.read_sql(text(query), engine)
    
    @staticmethod
    def test_connection(connection_string: str, db_type: str = "postgresql") -> Tuple[bool, str]:
        """Test database connection. Returns (success, error_message)"""
        try:
            # For PostgreSQL, connect to 'postgres' database by default if no database specified
            # PostgreSQL tries to connect to a database with the username if none is specified
            test_connection_string = connection_string
            if db_type.lower() in ["postgresql", "postgres"]:
                # Check if database is already specified in connection string
                # Format: postgresql://user:pass@host:port/dbname
                # If there's no / after the port, no database is specified
                if "@" in connection_string:
                    # Split at @ to get the part after credentials
                    after_at = connection_string.split("@", 1)[1]
                    # Check if there's a database specified (after the last /)
                    if "/" in after_at:
                        # Database might be specified, check if it's just a trailing /
                        parts = after_at.split("/", 1)
                        if len(parts) == 2 and parts[1].strip():
                            # Database is already specified
                            test_connection_string = connection_string
                        else:
                            # Trailing slash but no database name
                            test_connection_string = f"{connection_string}postgres"
                    else:
                        # No database specified, add 'postgres'
                        test_connection_string = f"{connection_string}/postgres"
                else:
                    # No @ in connection string (unlikely but handle it)
                    test_connection_string = connection_string
            elif db_type.lower() == "mysql":
                # For MySQL, we can connect without specifying a database
                # But if there's a trailing slash, remove it
                if connection_string.endswith("/"):
                    test_connection_string = connection_string[:-1]
            
            engine = create_engine(test_connection_string)
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True, ""
        except Exception as e:
            error_msg = str(e)
            # Extract more user-friendly error messages
            if "authentication failed" in error_msg.lower() or "password" in error_msg.lower():
                return False, f"Authentication failed: Please check your username and password. {error_msg}"
            elif "could not translate host name" in error_msg.lower() or "name resolution" in error_msg.lower():
                return False, f"Host not found: Please check the host address. {error_msg}"
            elif "connection refused" in error_msg.lower() or "refused" in error_msg.lower():
                return False, f"Connection refused: Please check the host and port. {error_msg}"
            elif "timeout" in error_msg.lower():
                return False, f"Connection timeout: The server did not respond. {error_msg}"
            elif "database" in error_msg.lower() and "does not exist" in error_msg.lower():
                return False, f"Database error: {error_msg}"
            else:
                return False, f"Connection error: {error_msg}"
    
    @staticmethod
    def list_databases(connection_string: str, db_type: str) -> List[str]:
        """List available databases"""
        try:
            # Build connection string for listing databases
            # For PostgreSQL, connect to 'postgres' database
            # For MySQL, connect without database
            if db_type.lower() == "mysql":
                # Remove database from connection string if present
                if "/" in connection_string:
                    parts = connection_string.rsplit("/", 1)
                    base_connection = parts[0]
                else:
                    base_connection = connection_string
                engine = create_engine(base_connection)
            elif db_type.lower() in ["postgresql", "postgres"]:
                # Connect to 'postgres' database to list databases
                # Check if database is already specified
                if "@" in connection_string:
                    after_at = connection_string.split("@", 1)[1]
                    if "/" in after_at:
                        parts = after_at.split("/", 1)
                        if len(parts) == 2 and parts[1].strip():
                            # Database is specified, replace with 'postgres'
                            before_db = connection_string.rsplit("/", 1)[0]
                            list_connection = f"{before_db}/postgres"
                        else:
                            # Trailing slash but no database name
                            list_connection = f"{connection_string}postgres"
                    else:
                        # No database specified, add 'postgres'
                        list_connection = f"{connection_string}/postgres"
                else:
                    list_connection = connection_string
                engine = create_engine(list_connection)
            else:
                engine = create_engine(connection_string)
            
            with engine.connect() as conn:
                if db_type.lower() == "mysql":
                    result = conn.execute(text("SHOW DATABASES"))
                    return [row[0] for row in result if row[0] not in ['information_schema', 'performance_schema', 'mysql', 'sys']]
                elif db_type.lower() in ["postgresql", "postgres"]:
                    result = conn.execute(text("SELECT datname FROM pg_database WHERE datistemplate = false"))
                    return [row[0] for row in result]
                elif db_type.lower() == "mssql":
                    result = conn.execute(text("SELECT name FROM sys.databases WHERE name NOT IN ('master', 'tempdb', 'model', 'msdb')"))
                    return [row[0] for row in result]
                else:
                    return []
        except Exception as e:
            raise Exception(f"Error listing databases: {str(e)}")
    
    @staticmethod
    def _build_connection_string(base_connection: str, database: str, db_type: str) -> str:
        """Build connection string with specific database"""
        # Remove any existing database from connection string
        # Format: scheme://user:pass@host:port/db?params
        
        # Find the scheme part (e.g., postgresql://, mysql+pymysql://)
        if "://" not in base_connection:
            # Invalid format, return as is
            return base_connection
        
        scheme_part = base_connection.split("://", 1)[0] + "://"
        rest = base_connection.split("://", 1)[1]
        
        if "@" in rest:
            # Split at @ to separate credentials from host/db
            parts = rest.split("@", 1)
            credentials = parts[0]
            host_and_db = parts[1]
            
            # Extract host:port (everything before the first /)
            if "/" in host_and_db:
                host_port = host_and_db.split("/", 1)[0]
                # Check if there are query parameters in the remaining part
                remaining = host_and_db.split("/", 1)[1]
                if "?" in remaining:
                    # Has query parameters, preserve them
                    params = remaining.split("?", 1)[1]
                    return f"{scheme_part}{credentials}@{host_port}/{database}?{params}"
                else:
                    return f"{scheme_part}{credentials}@{host_port}/{database}"
            else:
                # No database specified, check for query params
                if "?" in host_and_db:
                    host_port, params = host_and_db.split("?", 1)
                    return f"{scheme_part}{credentials}@{host_port}/{database}?{params}"
                else:
                    return f"{scheme_part}{credentials}@{host_and_db}/{database}"
        else:
            # No credentials (unlikely but handle it)
            if "/" in rest:
                host_port = rest.split("/", 1)[0]
                remaining = rest.split("/", 1)[1]
                if "?" in remaining:
                    params = remaining.split("?", 1)[1]
                    return f"{scheme_part}{host_port}/{database}?{params}"
                else:
                    return f"{scheme_part}{host_port}/{database}"
            else:
                if "?" in rest:
                    host_port, params = rest.split("?", 1)
                    return f"{scheme_part}{host_port}/{database}?{params}"
                else:
                    return f"{scheme_part}{rest}/{database}"
    
    @staticmethod
    def list_tables(connection_string: str, database: str, db_type: str) -> List[str]:
        """List tables in a database"""
        try:
            # Build connection string with the selected database
            db_connection = DataProcessor._build_connection_string(connection_string, database, db_type)
            print(f"DEBUG: Building connection for database '{database}', type: {db_type}")
            print(f"DEBUG: Original connection: {connection_string[:50]}...")
            print(f"DEBUG: New connection: {db_connection[:50]}...")
            
            engine = create_engine(db_connection)
            
            with engine.connect() as conn:
                if db_type.lower() == "mysql":
                    result = conn.execute(text(f"SHOW TABLES FROM `{database}`"))
                    tables = [row[0] for row in result]
                    print(f"DEBUG: Found {len(tables)} MySQL tables")
                    return tables
                elif db_type.lower() in ["postgresql", "postgres"]:
                    result = conn.execute(text("""
                        SELECT table_name 
                        FROM information_schema.tables 
                        WHERE table_schema = 'public'
                        ORDER BY table_name
                    """))
                    tables = [row[0] for row in result]
                    print(f"DEBUG: Found {len(tables)} PostgreSQL tables")
                    return tables
                elif db_type.lower() == "mssql":
                    result = conn.execute(text("""
                        SELECT table_name 
                        FROM information_schema.tables 
                        WHERE table_type = 'BASE TABLE'
                        ORDER BY table_name
                    """))
                    tables = [row[0] for row in result]
                    print(f"DEBUG: Found {len(tables)} SQL Server tables")
                    return tables
                else:
                    return []
        except Exception as e:
            import traceback
            error_trace = traceback.format_exc()
            print(f"ERROR in list_tables: {str(e)}")
            print(f"Traceback: {error_trace}")
            raise Exception(f"Error listing tables: {str(e)}")
    
    @staticmethod
    def load_tables(connection_string: str, database: str, tables: List[str], db_type: str) -> Dict[str, pd.DataFrame]:
        """Load data from multiple tables"""
        try:
            # Build connection string with the selected database
            db_connection = DataProcessor._build_connection_string(connection_string, database, db_type)
            engine = create_engine(db_connection)
            result = {}
            
            with engine.connect() as conn:
                for table in tables:
                    # Use proper table quoting based on database type
                    if db_type.lower() == "mysql":
                        query = text(f"SELECT * FROM `{table}` LIMIT 1000")
                    else:
                        query = text(f'SELECT * FROM "{table}" LIMIT 1000')
                    result[table] = pd.read_sql(query, conn)
            
            return result
        except Exception as e:
            raise Exception(f"Error loading tables: {str(e)}")
    
    @staticmethod
    def get_table_schema(connection_string: str, database: str, table_name: str, db_type: str) -> Dict[str, str]:
        """Get column names and types for a table"""
        try:
            db_connection = DataProcessor._build_connection_string(connection_string, database, db_type)
            engine = create_engine(db_connection)
            
            with engine.connect() as conn:
                if db_type.lower() == "mysql":
                    query = text(f"DESCRIBE `{table_name}`")
                    result = conn.execute(query)
                    schema = {row[0]: row[1] for row in result}
                elif db_type.lower() in ["postgresql", "postgres"]:
                    query = text(f"""
                        SELECT column_name, data_type 
                        FROM information_schema.columns 
                        WHERE table_name = '{table_name}' 
                        ORDER BY ordinal_position
                    """)
                    result = conn.execute(query)
                    schema = {row[0]: row[1] for row in result}
                else:
                    # Fallback: load a sample and infer schema
                    query = text(f'SELECT * FROM "{table_name}" LIMIT 1')
                    df = pd.read_sql(query, conn)
                    schema = {col: str(dtype) for col, dtype in df.dtypes.items()}
            
            return schema
        except Exception as e:
            raise Exception(f"Error getting table schema: {str(e)}")
    
    @staticmethod
    def join_tables(tables_storage: Dict[str, Dict], table_names: List[str], join_config: List[Dict[str, Any]], session_id: str) -> pd.DataFrame:
        """Join multiple tables based on join configuration"""
        try:
            # Reconstruct DataFrames from storage
            # tables_storage keys are like "{session_id}_{table_name}"
            dataframes = {}
            for table_name in table_names:
                table_id = f"{session_id}_{table_name}"
                if table_id in tables_storage:
                    table_data = tables_storage[table_id]
                    df_data = table_data["dataframe"]
                    dataframes[table_name] = pd.DataFrame(df_data)
                else:
                    raise ValueError(f"Table '{table_name}' not found in storage")
            
            if not dataframes:
                raise ValueError("No tables found in storage")
            
            # Start with the first table
            result_df = dataframes[table_names[0]].copy()
            
            # Apply joins sequentially
            for join_op in join_config:
                left_table = join_op.get("left_table")
                right_table = join_op.get("right_table")
                left_key = join_op.get("left_key")
                right_key = join_op.get("right_key")
                join_type = join_op.get("join_type", "inner")  # inner, left, right, outer
                
                if right_table not in dataframes:
                    raise ValueError(f"Table '{right_table}' not found")
                
                right_df = dataframes[right_table]
                
                # Handle column name conflicts with suffixes
                # Only add suffix if there are overlapping column names (excluding join keys)
                overlapping_cols = set(result_df.columns) & set(right_df.columns)
                overlapping_cols.discard(left_key)
                overlapping_cols.discard(right_key)
                
                if overlapping_cols:
                    suffixes = (f"_{left_table}", f"_{right_table}")
                else:
                    suffixes = ("", "")
                
                # Perform the join
                if join_type.lower() == "inner":
                    result_df = result_df.merge(right_df, left_on=left_key, right_on=right_key, how="inner", suffixes=suffixes)
                elif join_type.lower() == "left":
                    result_df = result_df.merge(right_df, left_on=left_key, right_on=right_key, how="left", suffixes=suffixes)
                elif join_type.lower() == "right":
                    result_df = result_df.merge(right_df, left_on=left_key, right_on=right_key, how="right", suffixes=suffixes)
                elif join_type.lower() == "outer":
                    result_df = result_df.merge(right_df, left_on=left_key, right_on=right_key, how="outer", suffixes=suffixes)
                else:
                    raise ValueError(f"Unsupported join type: {join_type}")
            
            return result_df
        except Exception as e:
            raise Exception(f"Error joining tables: {str(e)}")
    
    @staticmethod
    def load_from_bytes(data: bytes, file_type: str, **kwargs) -> pd.DataFrame:
        """Load data from bytes (for file uploads)"""
        if file_type == "csv":
            return pd.read_csv(io.BytesIO(data), **kwargs)
        elif file_type in ["xlsx", "xls"]:
            return pd.read_excel(io.BytesIO(data), **kwargs)
        else:
            raise ValueError(f"Unsupported file type: {file_type}")
    
    @staticmethod
    def get_data_summary(df: pd.DataFrame) -> Dict[str, Any]:
        """Get comprehensive summary of the dataframe"""
        # Get numeric summary (excluding datetime columns)
        numeric_cols = df.select_dtypes(include=[np.number]).columns
        numeric_summary = df[numeric_cols].describe().to_dict() if len(numeric_cols) > 0 else {}
        
        # Get datetime summary separately
        datetime_summary = {}
        datetime_cols = df.select_dtypes(include=['datetime64']).columns
        for col in datetime_cols:
            datetime_summary[col] = {
                "min": str(df[col].min()) if pd.notna(df[col].min()) else None,
                "max": str(df[col].max()) if pd.notna(df[col].max()) else None,
                "null_count": int(df[col].isnull().sum()),
                "null_percentage": float(df[col].isnull().sum() / len(df) * 100)
            }
        
        summary = {
            "shape": tuple(int(x) for x in df.shape),  # Convert numpy int64 to Python int
            "columns": list(df.columns),
            "dtypes": {col: str(dtype) for col, dtype in df.dtypes.items()},
            "missing_values": df.isnull().sum().to_dict(),
            "missing_percentage": (df.isnull().sum() / len(df) * 100).to_dict(),
            "numeric_summary": numeric_summary,
            "datetime_summary": datetime_summary,
            "categorical_summary": {},
            "duplicates": int(df.duplicated().sum()),
            "memory_usage": int(df.memory_usage(deep=True).sum())
        }
        
        # Categorical summary
        for col in df.select_dtypes(include=['object']).columns:
            summary["categorical_summary"][col] = {
                "unique_count": int(df[col].nunique()),
                "top_values": df[col].value_counts().head(5).to_dict()
            }
        
        # Convert all numpy types to native Python types (including Timestamps)
        summary = convert_numpy_types(summary)
        
        return summary
    
    @staticmethod
    def apply_cleaning_operations(df: pd.DataFrame, operations: List[Dict[str, Any]]) -> pd.DataFrame:
        """Apply cleaning operations to dataframe"""
        cleaned_df = df.copy()
        
        for op in operations:
            op_type = op.get("operation_type")
            columns = op.get("columns_affected", [])
            params = op.get("parameters", {})
            
            if op_type == "remove_duplicates":
                cleaned_df = cleaned_df.drop_duplicates(subset=columns if columns else None)
            
            elif op_type == "fill_missing":
                method = params.get("method", "mean")
                for col in columns:
                    if col in cleaned_df.columns:
                        is_numeric = pd.api.types.is_numeric_dtype(cleaned_df[col])
                        
                        if method == "mean" and is_numeric:
                            cleaned_df[col].fillna(cleaned_df[col].mean(), inplace=True)
                        elif method == "median" and is_numeric:
                            cleaned_df[col].fillna(cleaned_df[col].median(), inplace=True)
                        elif method == "mode":
                            mode_vals = cleaned_df[col].mode()
                            cleaned_df[col].fillna(mode_vals[0] if len(mode_vals) > 0 else None, inplace=True)
                        elif method == "forward_fill":
                            cleaned_df[col].fillna(method='ffill', inplace=True)
                        elif method == "backward_fill":
                            cleaned_df[col].fillna(method='bfill', inplace=True)
                        elif method == "value":
                            val = params.get("value")
                            if val is None or val == "":
                                val = 0 if is_numeric else "Unknown"
                            cleaned_df[col].fillna(val, inplace=True)
                        else:
                            # Fallback if method is unknown or type mismatch (e.g. mean on text)
                            val = 0 if is_numeric else "Unknown"
                            cleaned_df[col].fillna(val, inplace=True)
            
            elif op_type == "remove_outliers":
                for col in columns:
                    if col in cleaned_df.columns and cleaned_df[col].dtype in [np.number]:
                        Q1 = cleaned_df[col].quantile(0.25)
                        Q3 = cleaned_df[col].quantile(0.75)
                        IQR = Q3 - Q1
                        lower_bound = Q1 - 1.5 * IQR
                        upper_bound = Q3 + 1.5 * IQR
                        cleaned_df = cleaned_df[(cleaned_df[col] >= lower_bound) & (cleaned_df[col] <= upper_bound)]
            
            elif op_type == "normalize_column":
                for col in columns:
                    if col in cleaned_df.columns:
                        cleaned_df[col] = cleaned_df[col].astype(str).str.strip().str.lower()
            
            elif op_type == "convert_type":
                target_type = params.get("target_type", "float")
                for col in columns:
                    if col in cleaned_df.columns:
                        try:
                            if target_type == "datetime":
                                cleaned_df[col] = pd.to_datetime(cleaned_df[col], errors='coerce')
                            else:
                                cleaned_df[col] = cleaned_df[col].astype(target_type)
                        except:
                            pass
            
            elif op_type == "drop_columns":
                cleaned_df = cleaned_df.drop(columns=[c for c in columns if c in cleaned_df.columns])
        
        return cleaned_df

