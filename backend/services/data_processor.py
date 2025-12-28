import pandas as pd
import numpy as np
from typing import Dict, Any, Optional, List
import json
from sqlalchemy import create_engine, text
import io

def convert_numpy_types(obj):
    """Recursively convert numpy types to native Python types for JSON serialization"""
    if isinstance(obj, (np.integer, np.int64, np.int32, np.int16, np.int8)):
        return int(obj)
    elif isinstance(obj, (np.floating, np.float64, np.float32, np.float16)):
        return float(obj)
    elif isinstance(obj, np.bool_):
        return bool(obj)
    elif isinstance(obj, np.ndarray):
        return obj.tolist()
    elif isinstance(obj, dict):
        return {key: convert_numpy_types(value) for key, value in obj.items()}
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
        summary = {
            "shape": tuple(int(x) for x in df.shape),  # Convert numpy int64 to Python int
            "columns": list(df.columns),
            "dtypes": {col: str(dtype) for col, dtype in df.dtypes.items()},
            "missing_values": df.isnull().sum().to_dict(),
            "missing_percentage": (df.isnull().sum() / len(df) * 100).to_dict(),
            "numeric_summary": df.describe().to_dict() if len(df.select_dtypes(include=[np.number]).columns) > 0 else {},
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
        
        # Convert all numpy types to native Python types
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
                        if method == "mean" and cleaned_df[col].dtype in [np.number]:
                            cleaned_df[col].fillna(cleaned_df[col].mean(), inplace=True)
                        elif method == "median" and cleaned_df[col].dtype in [np.number]:
                            cleaned_df[col].fillna(cleaned_df[col].median(), inplace=True)
                        elif method == "mode":
                            cleaned_df[col].fillna(cleaned_df[col].mode()[0] if len(cleaned_df[col].mode()) > 0 else None, inplace=True)
                        elif method == "forward_fill":
                            cleaned_df[col].fillna(method='ffill', inplace=True)
                        elif method == "backward_fill":
                            cleaned_df[col].fillna(method='bfill', inplace=True)
                        else:
                            cleaned_df[col].fillna(params.get("value", ""), inplace=True)
            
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

