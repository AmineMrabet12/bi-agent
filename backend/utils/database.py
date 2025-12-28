from sqlalchemy import create_engine, text
from typing import Optional
import pandas as pd

def create_connection_string(
    db_type: str,
    host: str,
    port: int,
    database: str,
    username: str,
    password: str
) -> str:
    """Create database connection string"""
    if db_type.lower() == "postgresql":
        return f"postgresql://{username}:{password}@{host}:{port}/{database}"
    elif db_type.lower() == "mysql":
        return f"mysql+pymysql://{username}:{password}@{host}:{port}/{database}"
    elif db_type.lower() == "sqlite":
        return f"sqlite:///{database}"
    else:
        raise ValueError(f"Unsupported database type: {db_type}")

def test_connection(connection_string: str) -> bool:
    """Test database connection"""
    try:
        engine = create_engine(connection_string)
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception as e:
        print(f"Connection test failed: {str(e)}")
        return False

