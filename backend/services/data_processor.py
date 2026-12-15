"""Data ingestion (files + SQL), profiling and cleaning."""
from __future__ import annotations

import io
import ipaddress
import math
import re
import socket
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from fastapi import HTTPException
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.engine import URL, Engine, make_url
from sqlalchemy.exc import ArgumentError

from config import settings


def convert_numpy_types(obj):
    """Recursively convert numpy / pandas values into JSON-safe Python values."""
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        v = float(obj)
        return None if (math.isnan(v) or math.isinf(v)) else v
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, np.ndarray):
        return [convert_numpy_types(i) for i in obj.tolist()]
    if isinstance(obj, pd.Timestamp):
        return obj.isoformat() if pd.notna(obj) else None
    if hasattr(obj, "isoformat"):
        return obj.isoformat()
    if isinstance(obj, dict):
        return {str(k): convert_numpy_types(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [convert_numpy_types(i) for i in obj]
    try:
        if pd.isna(obj):
            return None
    except (TypeError, ValueError):
        pass
    return obj


def records(df: pd.DataFrame, limit: Optional[int] = None) -> List[Dict[str, Any]]:
    part = df if limit is None else df.head(limit)
    return convert_numpy_types(part.to_dict(orient="records"))


# ---------------------------------------------------------------------------
# SQL safety
# ---------------------------------------------------------------------------
_DRIVERS = {
    "postgresql": "postgresql+psycopg2",
    "postgres": "postgresql+psycopg2",
    "mysql": "mysql+pymysql",
    "mssql": "mssql+pyodbc",
}
_ALLOWED_DRIVERNAMES = {"postgresql", "postgresql+psycopg2", "mysql", "mysql+pymysql", "mssql+pyodbc"}
_METADATA_NETS = [ipaddress.ip_network("169.254.0.0/16"), ipaddress.ip_network("fd00:ec2::/32")]


def _check_host(host: Optional[str]) -> None:
    if not host:
        raise HTTPException(status_code=400, detail="A database host is required.")
    if settings.sql_allowed_hosts and host.lower() not in {h.lower() for h in settings.sql_allowed_hosts}:
        raise HTTPException(status_code=403, detail="This database host is not on the allowed list.")
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        raise HTTPException(status_code=400, detail="Host not found: please check the host address.")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        # Cloud metadata endpoints are never a legitimate database.
        if any(ip in net for net in _METADATA_NETS):
            raise HTTPException(status_code=403, detail="This database host is not allowed.")
        if not settings.sql_allow_private_hosts and (ip.is_private or ip.is_loopback or ip.is_reserved):
            raise HTTPException(status_code=403, detail="Private network database hosts are disabled on this server.")


def safe_url(connection_string: str, db_type: str = "postgresql", database: Optional[str] = None) -> URL:
    try:
        url = make_url(connection_string)
    except ArgumentError:
        raise HTTPException(status_code=400, detail="Invalid connection string.")
    if url.drivername not in _ALLOWED_DRIVERNAMES:
        raise HTTPException(status_code=400, detail="Only PostgreSQL, MySQL and SQL Server connections are supported.")
    if url.drivername in _DRIVERS:
        url = url.set(drivername=_DRIVERS[url.drivername])
    _check_host(url.host)
    # drop any driver options smuggled through the query string (e.g. init commands)
    allowed_query = {k: v for k, v in url.query.items() if k in {"sslmode", "driver", "charset", "Encrypt", "TrustServerCertificate"}}
    url = url.set(query=allowed_query)
    if database is not None:
        url = url.set(database=database)
    return url


def _engine(url: URL) -> Engine:
    connect_args: Dict[str, Any] = {}
    if url.drivername.startswith("postgresql"):
        connect_args = {"connect_timeout": 10, "options": "-c default_transaction_read_only=on -c statement_timeout=60000"}
    elif url.drivername.startswith("mysql"):
        connect_args = {"connect_timeout": 10, "read_timeout": 60}
    elif url.drivername.startswith("mssql"):
        connect_args = {"timeout": 10}
    return create_engine(url, connect_args=connect_args, pool_pre_ping=True, poolclass=None)


def _friendly_db_error(e: Exception) -> str:
    msg = str(e).lower()
    if "authentication failed" in msg or "access denied" in msg or "password" in msg:
        return "Authentication failed: please check the username and password."
    if "could not translate host name" in msg or "name resolution" in msg or "unknown host" in msg:
        return "Host not found: please check the host address."
    if "refused" in msg:
        return "Connection refused: please check the host and port."
    if "timeout" in msg or "timed out" in msg:
        return "Connection timed out: the server did not respond."
    if "does not exist" in msg:
        return "The database does not exist."
    return "Could not connect to the database. Please check the connection details."


_READ_ONLY_RE = re.compile(r"^\s*(select|with)\b", re.IGNORECASE)
_FORBIDDEN_RE = re.compile(
    r"\b(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|exec|execute|call|copy|"
    r"attach|pragma|into\s+outfile|load_file|pg_read_file|pg_sleep|sleep|benchmark)\b",
    re.IGNORECASE,
)


def validate_select(query: str) -> str:
    q = re.sub(r"--[^\n]*|/\*.*?\*/", " ", query or "", flags=re.DOTALL).strip().rstrip(";").strip()
    if not q or ";" in q:
        raise HTTPException(status_code=400, detail="Provide a single SELECT query.")
    if not _READ_ONLY_RE.match(q) or _FORBIDDEN_RE.search(q):
        raise HTTPException(status_code=400, detail="Only read-only SELECT queries are allowed.")
    return q


class DataProcessor:
    # ------------------------------------------------------------------ files
    @staticmethod
    def load_from_bytes(data: bytes, file_type: str) -> pd.DataFrame:
        if file_type == "csv":
            last_error: Optional[Exception] = None
            for encoding in ("utf-8-sig", "latin-1"):
                try:
                    df = pd.read_csv(io.BytesIO(data), sep=None, engine="python", encoding=encoding,
                                     skipinitialspace=True)
                    break
                except UnicodeDecodeError as e:
                    last_error = e
            else:
                raise ValueError(f"Could not decode CSV file: {last_error}")
        elif file_type in ("xlsx", "xls"):
            # Formula cells without a stored result would read as empty: compute them first.
            from services.xlsx_formulas import fill_missing_formula_values
            df = pd.read_excel(io.BytesIO(fill_missing_formula_values(data) or data))
        else:
            raise ValueError(f"Unsupported file type: {file_type}")
        if len(df) > settings.max_rows:
            raise HTTPException(status_code=413, detail=f"File has more than {settings.max_rows:,} rows.")
        df.columns = DataProcessor._clean_column_names(df.columns)
        return df

    @staticmethod
    def _clean_column_names(cols) -> List[str]:
        out, seen = [], {}
        for i, c in enumerate(cols):
            name = str(c).strip().strip('"').strip("'").strip() or f"column_{i + 1}"
            if name.lower().startswith("unnamed:"):
                name = f"column_{i + 1}"
            base, n = name, seen.get(name, 0)
            while name in seen:
                n += 1
                name = f"{base}_{n}"
            seen[base] = n
            seen[name] = 0
            out.append(name)
        return out

    # -------------------------------------------------------------------- SQL
    @staticmethod
    def test_connection(connection_string: str, db_type: str = "postgresql") -> Tuple[bool, str]:
        url = safe_url(connection_string, db_type)
        if url.drivername.startswith("postgresql") and not url.database:
            url = url.set(database="postgres")
        try:
            engine = _engine(url)
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            engine.dispose()
            return True, ""
        except Exception as e:  # noqa: BLE001 - surfaced as a friendly message
            return False, _friendly_db_error(e)

    @staticmethod
    def list_databases(connection_string: str, db_type: str) -> List[str]:
        url = safe_url(connection_string, db_type)
        if url.drivername.startswith("postgresql"):
            url = url.set(database="postgres")
            sql = "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname"
        elif url.drivername.startswith("mysql"):
            url = url.set(database=None)
            sql = "SHOW DATABASES"
        else:
            sql = "SELECT name FROM sys.databases WHERE name NOT IN ('master','tempdb','model','msdb') ORDER BY name"
        try:
            engine = _engine(url)
            with engine.connect() as conn:
                rows = [r[0] for r in conn.execute(text(sql))]
            engine.dispose()
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=_friendly_db_error(e))
        hidden = {"information_schema", "performance_schema", "mysql", "sys"}
        return [r for r in rows if r not in hidden]

    @staticmethod
    def _inspector_for(connection_string: str, database: str, db_type: str):
        url = safe_url(connection_string, db_type, database=database)
        engine = _engine(url)
        return engine, inspect(engine)

    @staticmethod
    def list_tables(connection_string: str, database: str, db_type: str) -> List[str]:
        try:
            engine, insp = DataProcessor._inspector_for(connection_string, database, db_type)
            names = sorted(insp.get_table_names()) + sorted(insp.get_view_names())
            engine.dispose()
            return names
        except HTTPException:
            raise
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=_friendly_db_error(e))

    @staticmethod
    def get_table_schema(connection_string: str, database: str, table_name: str, db_type: str) -> Dict[str, str]:
        try:
            engine, insp = DataProcessor._inspector_for(connection_string, database, db_type)
            known = set(insp.get_table_names()) | set(insp.get_view_names())
            if table_name not in known:
                raise HTTPException(status_code=404, detail="Table not found")
            cols = {c["name"]: str(c["type"]) for c in insp.get_columns(table_name)}
            engine.dispose()
            return cols
        except HTTPException:
            raise
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=_friendly_db_error(e))

    @staticmethod
    def load_tables(connection_string: str, database: str, tables: List[str], db_type: str) -> Dict[str, pd.DataFrame]:
        engine, insp = DataProcessor._inspector_for(connection_string, database, db_type)
        try:
            known = set(insp.get_table_names()) | set(insp.get_view_names())
            unknown = [t for t in tables if t not in known]
            if unknown:
                raise HTTPException(status_code=404, detail=f"Unknown table(s): {', '.join(unknown[:5])}")
            quote = engine.dialect.identifier_preparer.quote
            limit = settings.sql_row_limit
            result = {}
            with engine.connect() as conn:
                for t in tables:
                    if engine.dialect.name == "mssql":
                        q = f"SELECT TOP {limit} * FROM {quote(t)}"
                    else:
                        q = f"SELECT * FROM {quote(t)} LIMIT {limit}"
                    df = pd.read_sql(text(q), conn)
                    df.columns = DataProcessor._clean_column_names(df.columns)
                    result[t] = df
            return result
        except HTTPException:
            raise
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=_friendly_db_error(e))
        finally:
            engine.dispose()

    @staticmethod
    def load_sql(query: str, connection_string: str, db_type: str = "postgresql") -> pd.DataFrame:
        q = validate_select(query)
        url = safe_url(connection_string, db_type)
        engine = _engine(url)
        limit = settings.sql_row_limit
        wrapped = (f"SELECT TOP {limit} * FROM ({q}) AS agent_bi_q" if engine.dialect.name == "mssql"
                   else f"SELECT * FROM ({q}) AS agent_bi_q LIMIT {limit}")
        try:
            with engine.connect() as conn:
                df = pd.read_sql(text(wrapped), conn)
            df.columns = DataProcessor._clean_column_names(df.columns)
            return df
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=f"Query failed: {_friendly_db_error(e) if 'connect' in str(e).lower() else str(e).splitlines()[0][:200]}")
        finally:
            engine.dispose()

    # ------------------------------------------------------------------ joins
    @staticmethod
    def join_tables(frames: Dict[str, pd.DataFrame], base_table: str, join_config: List[Dict[str, Any]]) -> pd.DataFrame:
        if base_table not in frames:
            raise HTTPException(status_code=404, detail=f"Table '{base_table}' not found")
        result = frames[base_table].copy()
        for op in join_config or []:
            left, right = op.get("left_table"), op.get("right_table")
            lk, rk = op.get("left_key"), op.get("right_key")
            how = str(op.get("join_type", "inner")).lower()
            how = "outer" if how == "full" else how
            if how not in {"inner", "left", "right", "outer"}:
                raise HTTPException(status_code=400, detail=f"Unsupported join type: {how}")
            if right not in frames:
                raise HTTPException(status_code=404, detail=f"Table '{right}' not found")
            right_df = frames[right]
            if lk not in result.columns or rk not in right_df.columns:
                raise HTTPException(status_code=400, detail=f"Join keys not found: {lk} / {rk}")
            overlap = (set(result.columns) & set(right_df.columns)) - {lk, rk}
            suffixes = (f"_{left}", f"_{right}") if overlap else ("", "_r")
            # align key types so int/str mismatches don't silently produce empty joins
            if result[lk].dtype != right_df[rk].dtype:
                result = result.assign(**{lk: result[lk].astype(str)})
                right_df = right_df.assign(**{rk: right_df[rk].astype(str)})
            result = result.merge(right_df, left_on=lk, right_on=rk, how=how, suffixes=suffixes)
            if len(result) > settings.max_rows:
                raise HTTPException(status_code=413, detail="The join produced too many rows. Check the join keys.")
        return result

    # ----------------------------------------------------------------- summary
    @staticmethod
    def get_data_summary(df: pd.DataFrame) -> Dict[str, Any]:
        n = max(len(df), 1)
        numeric_cols = df.select_dtypes(include=[np.number]).columns
        datetime_cols = df.select_dtypes(include=["datetime64"]).columns
        summary = {
            "shape": tuple(int(x) for x in df.shape),
            "columns": [str(c) for c in df.columns],
            "dtypes": {str(c): str(t) for c, t in df.dtypes.items()},
            "missing_values": {str(k): int(v) for k, v in df.isnull().sum().items()},
            "missing_percentage": {str(k): float(v) / n * 100 for k, v in df.isnull().sum().items()},
            "numeric_summary": df[numeric_cols].describe().to_dict() if len(numeric_cols) else {},
            "datetime_summary": {
                str(c): {
                    "min": str(df[c].min()) if pd.notna(df[c].min()) else None,
                    "max": str(df[c].max()) if pd.notna(df[c].max()) else None,
                    "null_count": int(df[c].isnull().sum()),
                }
                for c in datetime_cols
            },
            "categorical_summary": {
                str(c): {"unique_count": int(df[c].nunique()),
                         "top_values": {str(k): int(v) for k, v in df[c].value_counts().head(5).items()}}
                for c in df.select_dtypes(include=["object", "category"]).columns
            },
            "duplicates": int(df.duplicated().sum()),
            "memory_usage": int(df.memory_usage(deep=True).sum()),
        }
        return convert_numpy_types(summary)

    # ---------------------------------------------------------------- cleaning
    @staticmethod
    def apply_cleaning_operations(df: pd.DataFrame, operations: List[Dict[str, Any]]) -> pd.DataFrame:
        out = df.copy()
        for op in operations or []:
            op_type = op.get("operation_type")
            cols = [c for c in (op.get("columns_affected") or []) if c in out.columns]
            params = op.get("parameters") or {}

            if op_type == "remove_duplicates":
                out = out.drop_duplicates(subset=cols or None)

            elif op_type == "fill_missing":
                method = params.get("method", "mean")
                for col in cols:
                    s = out[col]
                    numeric = pd.api.types.is_numeric_dtype(s)
                    if method == "mean" and numeric:
                        fill = s.mean()
                    elif method == "median" and numeric:
                        fill = s.median()
                    elif method == "mode":
                        modes = s.mode()
                        fill = modes.iloc[0] if len(modes) else None
                    elif method == "forward_fill":
                        out[col] = s.ffill()
                        continue
                    elif method == "backward_fill":
                        out[col] = s.bfill()
                        continue
                    elif method == "value" and params.get("value") not in (None, ""):
                        fill = params["value"]
                        if numeric:
                            try:
                                fill = float(fill)
                            except (TypeError, ValueError):
                                pass
                    else:
                        fill = 0 if numeric else "Unknown"
                    if fill is not None:
                        out[col] = s.fillna(fill)

            elif op_type == "remove_outliers":
                for col in cols:
                    if pd.api.types.is_numeric_dtype(out[col]):
                        q1, q3 = out[col].quantile(0.25), out[col].quantile(0.75)
                        iqr = q3 - q1
                        lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
                        out = out[out[col].isna() | out[col].between(lo, hi)]

            elif op_type in ("normalize_column", "trim_whitespace"):
                for col in cols:
                    s = out[col]
                    if s.dtype == object or pd.api.types.is_string_dtype(s):
                        cleaned = s.where(s.isna(), s.astype(str).str.strip())
                        if op_type == "normalize_column":
                            cleaned = cleaned.where(cleaned.isna(), cleaned.str.lower())
                        out[col] = cleaned

            elif op_type == "convert_type":
                target = params.get("target_type", "float")
                for col in cols:
                    try:
                        if target == "datetime":
                            out[col] = pd.to_datetime(out[col], errors="coerce", format="mixed")
                        elif target in ("float", "int"):
                            num = pd.to_numeric(out[col], errors="coerce")
                            out[col] = num.round().astype("Int64") if target == "int" else num
                        elif target == "bool":
                            out[col] = out[col].astype(str).str.lower().isin(["1", "true", "yes", "y", "oui"])
                        elif target == "category":
                            out[col] = out[col].astype("category")
                        elif target == "str":
                            out[col] = out[col].where(out[col].isna(), out[col].astype(str))
                    except (TypeError, ValueError):
                        continue

            elif op_type == "drop_columns":
                out = out.drop(columns=cols)
        return out.reset_index(drop=True)
