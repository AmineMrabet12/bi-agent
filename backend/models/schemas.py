from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from enum import Enum

class DataSourceType(str, Enum):
    CSV = "csv"
    EXCEL = "excel"
    SQL = "sql"

class DataSource(BaseModel):
    type: DataSourceType
    file_path: Optional[str] = None
    sql_query: Optional[str] = None
    sql_connection_string: Optional[str] = None

class CleaningOperation(BaseModel):
    operation_type: str  # e.g., "remove_duplicates", "fill_missing", "normalize"
    description: str
    columns_affected: List[str]
    parameters: Dict[str, Any] = {}

class CleaningProposal(BaseModel):
    operations: List[CleaningOperation]
    reasoning: str
    expected_impact: str

class DashboardConfig(BaseModel):
    chart_types: List[str]
    metrics: List[str]
    dimensions: List[str]
    filters: Optional[Dict[str, Any]] = None

class DashboardResponse(BaseModel):
    dashboard_id: str
    charts: List[Dict[str, Any]]
    insights: List[str]
    config: DashboardConfig

