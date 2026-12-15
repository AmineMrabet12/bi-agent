"""Agent BI API."""
from __future__ import annotations

import io
import json
import logging
import re
import uuid
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse

import pandas as pd
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

import account
import workspaces
import automation
import billing
import datasources
import metrics_api
import oauth
from datalab.router import router as datalab_router
import embed_filters
import sharing
import storage
from config import settings
from security import Principal, SecurityHeadersMiddleware, _rate_limit, ensure_ai_quota, get_principal
from services import chart_engine, exporters, templates
from services.bi_agent import BIAgent
from services.data_processor import DataProcessor, convert_numpy_types, records
from storage import JOINED_TABLE, MAIN_TABLE, Session, sessions

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("agent_bi")

app = FastAPI(
    title="Agent BI API",
    version="2.0.0",
    docs_url=None if settings.is_production else "/docs",
    redoc_url=None,
    openapi_url=None if settings.is_production else "/openapi.json",
)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Client-Id", "X-Workspace-Id"],
    expose_headers=["Content-Disposition"],
)

# Accounts, projects and saved cleaning rules (mounted before the SPA catch-all route).
app.include_router(account.router)
app.include_router(workspaces.router)
app.include_router(datasources.router)
app.include_router(sharing.router)
app.include_router(billing.router)
app.include_router(metrics_api.router)
app.include_router(automation.router)
app.include_router(oauth.router)
app.include_router(datalab_router)

processor = DataProcessor()
Lang = Literal["en", "fr"]


# ---------------------------------------------------------------------------
# error handling: never leak stack traces to clients
# ---------------------------------------------------------------------------
@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    ref = uuid.uuid4().hex[:8]
    log.exception("Unhandled error [%s] on %s", ref, request.url.path)
    return JSONResponse(status_code=500, content={"detail": f"Something went wrong (ref {ref}). Please try again."})


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    where = ".".join(str(p) for p in first.get("loc", [])[1:])
    msg = str(first.get("msg", ""))
    if msg.startswith("Value error, "):  # our own validators write messages meant for people
        return JSONResponse(status_code=422, content={"detail": msg[len("Value error, "):]})
    return JSONResponse(status_code=422, content={"detail": f"Invalid request: {where} {msg}".strip()})


@app.on_event("startup")
def _startup() -> None:
    removed = sessions.purge_expired()
    if removed:
        log.info("Purged %d expired sessions", removed)
    if not settings.anthropic_api_key:
        log.warning("ANTHROPIC_API_KEY is not set: AI features will return 503.")
    from services import scheduler

    scheduler.start()


@app.on_event("shutdown")
def _shutdown() -> None:
    from services import scheduler

    scheduler.stop()


# ---------------------------------------------------------------------------
# request models
# ---------------------------------------------------------------------------
class Base(BaseModel):
    model_config = ConfigDict(extra="ignore")


class SessionReq(Base):
    session_id: str
    table_name: Optional[str] = None
    language: Lang = "en"


class AnalyzeReq(SessionReq):
    use_cleaned_data: bool = False
    user_request: str = Field("", max_length=4000)
    data_dictionary: Optional[Dict[str, Any]] = None


class CleaningReq(SessionReq):
    operations: List[Dict[str, Any]] = Field(default_factory=list, max_length=200)


class DictReq(SessionReq):
    data_dictionary: Optional[Dict[str, Any]] = None


class DashboardReq(DictReq):
    user_request: str = Field("", max_length=4000)
    template_id: Optional[str] = Field(None, max_length=40)


class MoreChartsReq(DictReq):
    existing_chart_titles: List[str] = Field(default_factory=list, max_length=200)


class ChartActionReq(DictReq):
    chart_index: int = 0
    chart: Optional[Dict[str, Any]] = None
    action: Literal["regenerate", "fix", "verify", "custom"] = "regenerate"
    user_request: str = Field("", max_length=4000)


class Scenario(Base):
    column: str = Field(..., max_length=200)
    change_pct: float = Field(..., ge=-100, le=1000)


class ComputeReq(SessionReq):
    charts: List[Dict[str, Any]] = Field(default_factory=list, max_length=60)
    scenario: Optional[Scenario] = None  # what-if: scale one numeric column


class AskTurn(Base):
    role: Literal["user", "assistant"]
    text: str = Field(..., max_length=4000)


class AskReq(DictReq):
    question: str = Field(..., min_length=2, max_length=1000)
    history: List[AskTurn] = Field(default_factory=list, max_length=12)


class ReportReq(Base):
    charts: List[Dict[str, Any]] = Field(default_factory=list, max_length=60)
    session_id: Optional[str] = None
    table_name: Optional[str] = None
    language: Lang = "en"


class SqlConnReq(Base):
    connection_string: str = Field(..., max_length=2000)
    db_type: str = "postgresql"


class SqlDbReq(SqlConnReq):
    database: str = Field(..., max_length=200)


class SqlTableReq(SqlDbReq):
    table_name: str = Field(..., max_length=300)


class SqlUploadReq(Base):
    connection_string: str = Field(..., max_length=2000)
    db_type: str = "postgresql"
    database: Optional[str] = None
    tables: List[str] = Field(default_factory=list, max_length=50)
    query: Optional[str] = Field(None, max_length=20000)


class AutoModelReq(Base):
    session_id: str
    table_names: List[str] = Field(..., max_length=50)


class SaveModelReq(Base):
    session_id: str
    model_config_: Dict[str, Any] = Field(..., alias="model_config")


class JoinReq(Base):
    session_id: str
    join_config: List[Dict[str, Any]] = Field(default_factory=list, max_length=20)
    preview: bool = False
    output_table_name: str = Field(JOINED_TABLE, max_length=100)


class TcdReq(SessionReq):
    use_cleaned_data: bool = True
    configs: List[Dict[str, Any]] = Field(default_factory=list, max_length=20)


class ExportReq(SessionReq):
    title: str = Field("Dashboard", max_length=120)
    charts: List[Dict[str, Any]] = Field(..., max_length=60)


class EmbedReq(Base):
    embed_id: Optional[str] = None
    session_id: Optional[str] = None
    table_name: Optional[str] = None
    title: str = Field("Dashboard", max_length=120)
    charts: List[Dict[str, Any]] = Field(..., max_length=60)
    insights: List[str] = Field(default_factory=list, max_length=20)
    allowed_origins: List[str] = Field(default_factory=list, max_length=20)
    theme: Literal["light", "dark"] = "light"
    show_insights: bool = True
    # Link to a saved project: the embed then updates on every data refresh.
    project_id: Optional[str] = None
    # Per-viewer filtering (Agency plan): columns the host site may filter on, with a signed token.
    filter_columns: List[str] = Field(default_factory=list, max_length=10)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _session(req_session_id: str, p: Principal) -> Session:
    return sessions.get(req_session_id, p.owner)


def _agent(p: Principal) -> BIAgent:
    ensure_ai_quota(p)
    return BIAgent(p.owner)


def _table_payload(df: pd.DataFrame) -> Dict[str, Any]:
    return {
        "summary": processor.get_data_summary(df),
        "sample_data": records(df, 5),
        "columns": [str(c) for c in df.columns],
        "shape": [int(x) for x in df.shape],
    }


def _require_rows(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        raise HTTPException(status_code=400, detail="This table has no rows.")
    return df


def _dashboard_key(s: Session, table_name: Optional[str]) -> str:
    return s.key(table_name)


# ---------------------------------------------------------------------------
# public endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/public-config")
def public_config():
    return {
        "brand": {
            "name": settings.brand_name,
            "logo_url": settings.brand_logo_url,
            "accent": settings.brand_accent,
            "support_email": settings.brand_support_email,
        },
        "auth_required": settings.auth_required,
        "ai_enabled": bool(settings.anthropic_api_key),
        "model": settings.claude_model,
        "limits": {"max_upload_mb": settings.max_upload_mb},
    }


@app.get("/api/embeds/{embed_id}/public")
def embed_public(embed_id: str, request: Request, t: Optional[str] = None):
    """Public dashboard data. Embeds with per-viewer filtering need a token signed by the host site."""
    if not re.fullmatch(r"emb_[A-Za-z0-9_-]{10,64}", embed_id):
        raise HTTPException(status_code=404, detail="Dashboard not found")
    _rate_limit(f"embed:{request.client.host if request.client else '-'}")
    e = storage.get_embed(embed_id, count_view=True)
    if not e:
        raise HTTPException(status_code=404, detail="Dashboard not found")
    payload = e["payload"]
    charts = payload.get("charts", [])
    filtered = False
    if e.get("filter_columns"):
        charts = embed_filters.filtered_charts(e, t)
        filtered = True
    return {
        "id": e["id"],
        "title": e["title"],
        "theme": e["theme"],
        "charts": charts,
        # Insights describe the whole dataset, so they are hidden from filtered viewers.
        "insights": payload.get("insights", []) if payload.get("show_insights", True) and not filtered else [],
        "updated_at": e["updated_at"],
        "refreshed_at": payload.get("refreshed_at"),
        "brand": embed_filters.brand_for_embed(e),
    }


# ---------------------------------------------------------------------------
# data loading
# ---------------------------------------------------------------------------
@app.post("/api/upload")
def upload_file(file: UploadFile = File(...), p: Principal = Depends(get_principal)):
    name = file.filename or "upload"
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ("csv", "xlsx", "xls"):
        raise HTTPException(status_code=400, detail="Unsupported file type. Upload a CSV or Excel file.")
    limit = settings.max_upload_mb * 1024 * 1024
    buf = io.BytesIO()
    while chunk := file.file.read(1024 * 1024):
        buf.write(chunk)
        if buf.tell() > limit:
            raise HTTPException(status_code=413, detail=f"File is larger than {settings.max_upload_mb} MB.")
    try:
        df = processor.load_from_bytes(buf.getvalue(), ext)
    except HTTPException:
        raise
    except Exception as e:  # noqa: BLE001 - parsing errors are user errors
        log.info("Upload parse failure: %s", e)
        raise HTTPException(status_code=400, detail="Could not read this file. Check that it is a valid CSV or Excel file.")
    if df.empty or not len(df.columns):
        raise HTTPException(status_code=400, detail="The file contains no data.")
    s = sessions.create(p.owner, {MAIN_TABLE: df}, multi=False)
    return {"session_id": s.id, **_table_payload(df)}


@app.post("/api/test-sql-connection")
def test_sql_connection(req: SqlConnReq, p: Principal = Depends(get_principal)):
    ok, err = processor.test_connection(req.connection_string, req.db_type)
    return {"connected": ok, "error": err or None}


@app.post("/api/list-databases")
def list_databases(req: SqlConnReq, p: Principal = Depends(get_principal)):
    return {"databases": processor.list_databases(req.connection_string, req.db_type)}


@app.post("/api/list-tables")
def list_tables(req: SqlDbReq, p: Principal = Depends(get_principal)):
    return {"tables": processor.list_tables(req.connection_string, req.database, req.db_type)}


@app.post("/api/get-table-schema")
def get_table_schema(req: SqlTableReq, p: Principal = Depends(get_principal)):
    return {"schema": processor.get_table_schema(req.connection_string, req.database, req.table_name, req.db_type)}


@app.post("/api/upload-sql")
def upload_sql(req: SqlUploadReq, p: Principal = Depends(get_principal)):
    if req.tables and req.database:
        frames = processor.load_tables(req.connection_string, req.database, req.tables, req.db_type)
        if not frames:
            raise HTTPException(status_code=400, detail="No tables were loaded")
        s = sessions.create(p.owner, frames, multi=True)
        return {
            "session_id": s.id,
            "tables": {name: _table_payload(df) for name, df in frames.items()},
            "table_names": list(frames.keys()),
            "is_multi_table": True,
        }
    if req.query:
        df = processor.load_sql(req.query, req.connection_string, req.db_type)
        s = sessions.create(p.owner, {MAIN_TABLE: df}, multi=False)
        return {"session_id": s.id, **_table_payload(df), "is_multi_table": False}
    raise HTTPException(status_code=400, detail="Provide either a query or a database with tables.")


@app.post("/api/data-meta")
def data_meta(req: SessionReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = s.original(req.table_name)
    return {
        "columns": [str(c) for c in df.columns],
        "dtypes": {str(c): str(t) for c, t in df.dtypes.items()},
        "row_count": int(len(df)),
        "column_count": int(len(df.columns)),
        "memory_mb": round(df.memory_usage(deep=True).sum() / (1024 * 1024), 2),
    }


@app.post("/api/full-data")
def full_data(req: SessionReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = s.original(req.table_name)
    cap = 50_000
    return {"rows": records(df, cap), "columns": [str(c) for c in df.columns], "truncated": len(df) > cap}


# ---------------------------------------------------------------------------
# AI: understanding + cleaning
# ---------------------------------------------------------------------------
@app.post("/api/generate-dictionary")
def generate_dictionary(req: SessionReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.original(req.table_name))
    return _agent(p).generate_data_dictionary(df, req.language)


@app.post("/api/analyze")
def analyze(req: AnalyzeReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    if req.use_cleaned_data and not s.has_cleaned(req.table_name):
        raise HTTPException(status_code=404, detail="No cleaned data yet. Apply cleaning operations first.")
    df = _require_rows(s.frame(req.table_name, prefer_cleaned=req.use_cleaned_data))
    proposal = _agent(p).analyze_data(df, req.user_request, req.use_cleaned_data, req.data_dictionary, req.language)
    return {
        "session_id": s.id,
        "table_name": req.table_name if s.is_multi_table else None,
        "proposal": proposal,
        "is_cleaned_data": req.use_cleaned_data,
    }


@app.post("/api/apply-cleaning")
def apply_cleaning(req: CleaningReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    key = s.key(req.table_name)
    base = s.frame(req.table_name, prefer_cleaned=True)  # iterative cleaning builds on previous result
    cleaned = processor.apply_cleaning_operations(base, req.operations)
    s.cleaned[key] = cleaned
    sessions.save(s)
    return {
        "session_id": s.id,
        "table_name": req.table_name if s.is_multi_table else None,
        "summary": processor.get_data_summary(cleaned),
        "shape": [int(x) for x in cleaned.shape],
        "columns": [str(c) for c in cleaned.columns],
    }


@app.post("/api/data-quality")
def data_quality(req: DictReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.original(req.table_name))
    specs = _agent(p).design_quality_charts(df, req.data_dictionary, req.language)
    charts, errors = chart_engine.compute_charts(df, specs)
    if not charts:
        log.warning("Data-quality charts failed: %s", errors)
        raise HTTPException(status_code=502, detail="Could not build data-quality charts. Please retry.")
    return {
        "summary": processor.get_data_summary(df),
        "scores": chart_engine.quality_scores(df),
        "charts": charts,
        "warnings": errors,
    }


# ---------------------------------------------------------------------------
# AI: dashboards
# ---------------------------------------------------------------------------
@app.post("/api/generate-dashboard")
def generate_dashboard(req: DashboardReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    agent = _agent(p)
    specs = agent.design_dashboard(df, req.data_dictionary, req.user_request, req.language,
                                   metrics=metrics_api.for_principal(p),
                                   template_guidance=templates.guidance(req.template_id))
    charts, errors = chart_engine.compute_charts(df, specs)
    # one repair round for charts that failed to compute
    if errors and len(charts) < len(specs):
        failed = [sp for sp in specs if sp.get("id") not in {c["id"] for c in charts}][:3]
        for sp, err in zip(failed, errors):
            try:
                fixed = agent.redesign_chart(df, sp, "fix", data_dictionary=req.data_dictionary,
                                             language=req.language, error=err)
                charts.append(chart_engine.compute_chart(df, fixed))
            except (HTTPException, chart_engine.ChartError, KeyError, ValueError):
                continue
    if not charts:
        raise HTTPException(status_code=502, detail="The AI could not design a dashboard for this data. Please retry.")
    try:
        insights = agent.generate_insights(df, charts, req.language)
    except HTTPException as e:
        log.warning("Insights failed: %s", e.detail)
        insights = []
    key = _dashboard_key(s, req.table_name)
    s.dashboards[key] = {"charts": [{k: v for k, v in c.items() if k != "data"} for c in charts]}
    sessions.save(s)
    return {
        "dashboard_id": f"{s.id}:{key}",
        "session_id": s.id,
        "table_name": req.table_name if s.is_multi_table else None,
        "charts": charts,
        "insights": insights,
        "warnings": errors,
        "version": 2,
    }


@app.post("/api/add-dashboard-charts")
def add_dashboard_charts(req: MoreChartsReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    specs = _agent(p).design_more_charts(df, req.existing_chart_titles, req.data_dictionary, req.language)
    charts, errors = chart_engine.compute_charts(df, specs)
    if not charts:
        raise HTTPException(status_code=502, detail="No additional charts could be generated. Please retry.")
    return {"charts": charts, "warnings": errors}


@app.post("/api/chart-action")
def chart_action(req: ChartActionReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    current = req.chart
    if current is None:
        stored = s.dashboards.get(_dashboard_key(s, req.table_name), {}).get("charts", [])
        current = stored[req.chart_index] if 0 <= req.chart_index < len(stored) else {}
    agent = _agent(p)
    spec = agent.redesign_chart(df, current, req.action, req.user_request, req.data_dictionary, req.language)
    try:
        chart = chart_engine.compute_chart(df, spec)
    except (chart_engine.ChartError, KeyError, ValueError) as e:
        spec = agent.redesign_chart(df, spec, "fix", data_dictionary=req.data_dictionary,
                                    language=req.language, error=str(e))
        try:
            chart = chart_engine.compute_chart(df, spec)
        except (chart_engine.ChartError, KeyError, ValueError) as e2:
            raise HTTPException(status_code=422, detail=f"The chart could not be built: {e2}")
    if current and current.get("id"):
        chart["id"] = current["id"]
    return {"chart": chart}


@app.post("/api/compute-charts")
def compute_charts(req: ComputeReq, p: Principal = Depends(get_principal)):
    """Recompute chart data from specs (fresh data, manual edits). No AI involved."""
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    if req.scenario:
        try:
            df = chart_engine.apply_scenario(df, req.scenario.model_dump())
        except (chart_engine.ChartError, KeyError) as e:
            raise HTTPException(status_code=400, detail=str(e))
    charts, errors = chart_engine.compute_charts(df, req.charts)
    return {"charts": charts, "warnings": errors, "scenario": req.scenario.model_dump() if req.scenario else None}


@app.post("/api/ask")
def ask_data(req: AskReq, p: Principal = Depends(get_principal)):
    """Ask your data: the AI designs one chart, the server computes it, the AI explains the real numbers."""
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    agent = _agent(p)
    plan = agent.plan_answer(df, req.question, [t.model_dump() for t in req.history], req.data_dictionary,
                             req.language, metrics=metrics_api.for_principal(p))
    if not plan.get("answerable"):
        return {"answer": plan.get("reason") or "This dataset can't answer that question.", "chart": None,
                "follow_ups": []}
    try:
        chart = chart_engine.compute_chart(df, plan["chart"])
    except (chart_engine.ChartError, KeyError, ValueError) as e:
        spec = agent.redesign_chart(df, plan["chart"], "fix", user_request=req.question,
                                    data_dictionary=req.data_dictionary, language=req.language, error=str(e))
        try:
            chart = chart_engine.compute_chart(df, spec)
        except (chart_engine.ChartError, KeyError, ValueError):
            return {"answer": "I couldn't compute an answer to that question. Try rephrasing it.", "chart": None,
                    "follow_ups": []}
    chart = convert_numpy_types(chart)
    explained = agent.explain_answer(req.question, chart, req.language)
    return {"answer": explained.get("answer", ""), "chart": chart, "follow_ups": explained.get("follow_ups", [])[:3]}


@app.get("/api/templates")
def list_templates():
    return {"templates": templates.catalog()}


@app.post("/api/templates/{template_id}/sample")
def template_sample(template_id: str, p: Principal = Depends(get_principal)):
    if template_id not in templates.BY_ID:
        raise HTTPException(status_code=404, detail="Template not found")
    df = templates.sample(template_id)
    s = sessions.create(p.owner, {MAIN_TABLE: df}, multi=False)
    return {"session_id": s.id, "template_id": template_id,
            "file_name": f"Sample - {templates.BY_ID[template_id]['name']}.csv", **_table_payload(df)}


@app.post("/api/generate-report")
def generate_report(req: ReportReq, p: Principal = Depends(get_principal)):
    if not req.charts:
        raise HTTPException(status_code=400, detail="No charts provided.")
    return _agent(p).generate_report(req.charts, req.language)


# ---------------------------------------------------------------------------
# exports & embeds
# ---------------------------------------------------------------------------
def _zip_response(data: bytes, filename: str) -> Response:
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", filename)
    return Response(content=data, media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="{safe}"'})


@app.post("/api/export/powerbi")
def export_powerbi(req: ExportReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    data = exporters.export_powerbi(df, req.charts, req.title)
    return _zip_response(data, f"{exporters._slug(req.title)}-powerbi.zip")


class PptxReq(Base):
    session_id: Optional[str] = None
    table_name: Optional[str] = None
    title: str = Field("Dashboard", max_length=120)
    charts: List[Dict[str, Any]] = Field(..., max_length=60)
    insights: List[str] = Field(default_factory=list, max_length=20)


@app.post("/api/export/pptx")
def export_pptx(req: PptxReq, p: Principal = Depends(get_principal)):
    """PowerPoint deck with native, editable charts (numbers recomputed from the session when available)."""
    from services import pptx_export
    from sharing import brand_of

    charts = req.charts
    if req.session_id:
        try:
            charts, _ = chart_engine.compute_charts(_session(req.session_id, p).frame(req.table_name), req.charts)
        except HTTPException:
            pass
    ws = None
    if p.is_authenticated:
        from context import membership

        ws = membership(p.user_id, p.workspace_hint) or membership(p.user_id, None)
    data = pptx_export.build_pptx(req.title, charts, req.insights, brand_of(ws or {}))
    name = f"{exporters._slug(req.title)}.pptx"
    return Response(content=data, media_type="application/vnd.openxmlformats-officedocument.presentationml.presentation",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@app.post("/api/export/quicksight")
def export_quicksight(req: ExportReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name))
    data = exporters.export_quicksight(df, req.charts, req.title)
    return _zip_response(data, f"{exporters._slug(req.title)}-quicksight.zip")


def _normalize_origin(origin: str) -> str:
    u = urlparse(origin.strip())
    if u.scheme not in ("http", "https") or not u.netloc or any(c in u.netloc for c in " ;'\""):
        raise HTTPException(status_code=400, detail=f"Invalid website origin: {origin}")
    return f"{u.scheme}://{u.netloc}".lower()


def _embed_response(embed_id: str) -> Dict[str, Any]:
    url = f"{settings.public_base_url}/embed/{embed_id}"
    return {
        "embed_id": embed_id,
        "url": url,
        "iframe": (f'<iframe src="{url}" title="Dashboard" width="100%" height="900" '
                   f'style="border:0;border-radius:12px" loading="lazy"></iframe>'),
        "script": (f'<div data-agentbi-embed="{embed_id}"></div>\n'
                   f'<script async src="{settings.public_base_url}/embed.js"></script>'),
    }


@app.post("/api/embeds")
def publish_embed(req: EmbedReq, p: Principal = Depends(get_principal)):
    origins = [_normalize_origin(o) for o in req.allowed_origins if o.strip()]
    charts = req.charts
    if req.session_id:
        # Recompute from the server-side data so the published numbers are authoritative.
        try:
            s = _session(req.session_id, p)
            charts, _ = chart_engine.compute_charts(s.frame(req.table_name), req.charts)
        except HTTPException:
            pass
    payload = {"charts": charts, "insights": req.insights, "show_insights": req.show_insights}
    if len(json.dumps(payload, default=str)) > 3_000_000:
        raise HTTPException(status_code=413, detail="This dashboard is too large to publish.")
    link = embed_filters.check_link(p, req.project_id, req.filter_columns, req.table_name)
    embed_id = req.embed_id or storage.new_embed_id()
    storage.upsert_embed(embed_id, p.owner, req.title, convert_numpy_types(payload), origins, req.theme)
    secret = embed_filters.save_link(embed_id, link)
    out = {**_embed_response(embed_id), "allowed_origins": origins, "filter_columns": link.get("filter_columns") or []}
    if secret:
        out["filter_secret"] = secret  # shown once
    return out


@app.get("/api/embeds")
def list_embeds(p: Principal = Depends(get_principal)):
    return {"embeds": [{**e, **_embed_response(e["id"])} for e in storage.list_embeds(p.owner)]}


@app.post("/api/embeds/{embed_id}/filter-secret")
def rotate_filter_secret(embed_id: str, p: Principal = Depends(get_principal)):
    return {"filter_secret": embed_filters.rotate_secret(embed_id, p.owner)}


@app.delete("/api/embeds/{embed_id}")
def revoke_embed(embed_id: str, p: Principal = Depends(get_principal)):
    if not storage.revoke_embed(embed_id, p.owner):
        raise HTTPException(status_code=404, detail="Embed not found")
    return {"revoked": True}


@app.get("/api/usage")
def usage(p: Principal = Depends(get_principal)):
    limit = settings.ai_daily_limit_anonymous
    if p.is_authenticated:
        import plans
        from context import membership

        ws = membership(p.user_id, p.workspace_hint) or membership(p.user_id, None)
        limit = plans.limits((ws or {}).get("plan"))["ai_daily"]
    return {"today": storage.ai_calls_today(p.owner), "daily_limit": limit, "history": storage.usage_summary(p.owner)}


# ---------------------------------------------------------------------------
# modelling, joins, pivots
# ---------------------------------------------------------------------------
@app.post("/api/auto-model")
def auto_model(req: AutoModelReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    schemas = {}
    for t in req.table_names:
        if t in s.tables:
            schemas[t] = {str(c): str(dt) for c, dt in s.tables[t].dtypes.items()}
    if not schemas:
        raise HTTPException(status_code=400, detail="None of these tables exist in the session.")
    agent = _agent(p)
    relationships = agent.propose_relationships(schemas)
    return {"joins": relationships, "schema_suggestion": agent.suggest_star_schema(schemas, relationships)}


@app.post("/api/save-model")
def save_model(req: SaveModelReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    s.model_schema = req.model_config_
    sessions.save(s)
    return {"status": "success", "message": "Data model saved"}


@app.post("/api/join-tables")
def join_tables(req: JoinReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    if not s.is_multi_table or len(s.tables) < 2:
        raise HTTPException(status_code=400, detail="Joins need at least two tables.")
    base = (req.join_config[0].get("left_table") if req.join_config else None) or s.table_order[0]
    frames = {k: v for k, v in s.tables.items() if k != JOINED_TABLE}
    result = processor.join_tables(frames, base, req.join_config)
    if req.preview:
        return {"preview": True, "sample_data": records(result, 5),
                "columns": [str(c) for c in result.columns], "shape": [int(x) for x in result.shape]}
    name = re.sub(r"[^\w -]", "", req.output_table_name).strip() or JOINED_TABLE
    s.tables[name] = result
    s.cleaned.pop(name, None)
    if name not in s.table_order:
        s.table_order.append(name)
    sessions.save(s)
    return {"session_id": s.id, "table_name": name, **_table_payload(result)}


@app.post("/api/suggest-tcd")
def suggest_tcd(req: TcdReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name, prefer_cleaned=req.use_cleaned_data))
    return {"suggestions": _agent(p).suggest_pivots(df, req.language)}


@app.post("/api/generate-tcd")
def generate_tcd(req: TcdReq, p: Principal = Depends(get_principal)):
    s = _session(req.session_id, p)
    df = _require_rows(s.frame(req.table_name, prefer_cleaned=req.use_cleaned_data))
    cols = set(map(str, df.columns))
    results = []
    for cfg in req.configs:
        name = str(cfg.get("name", "Pivot table"))[:120]
        try:
            rows = [c for c in cfg.get("rows", []) if c in cols]
            pcols = [c for c in cfg.get("columns", []) if c in cols]
            values = [c for c in cfg.get("values", []) if c in cols]
            agg = cfg.get("aggfunc", "sum")
            if agg not in ("sum", "mean", "count", "min", "max", "median"):
                agg = "sum"
            if not rows and not pcols:
                continue
            if not values:
                values, agg = [str(df.columns[0])], "count"
            work = df
            if agg in ("sum", "mean", "median"):
                work = df.assign(**{v: pd.to_numeric(df[v], errors="coerce") for v in values})
            pivot = pd.pivot_table(work, values=values, index=rows or None, columns=pcols or None,
                                   aggfunc=agg, fill_value=0)
            if not isinstance(pivot, pd.DataFrame):
                pivot = pivot.to_frame()
            pivot = pivot.reset_index() if (rows or isinstance(pivot.index, pd.MultiIndex)) else pivot
            if isinstance(pivot.columns, pd.MultiIndex):
                pivot.columns = ["_".join(map(str, c)).strip("_") for c in pivot.columns.values]
            results.append({"name": name, "columns": [str(c) for c in pivot.columns],
                            "data": records(pivot, 100), "config": cfg})
        except (KeyError, ValueError, TypeError) as e:
            results.append({"name": name, "error": str(e)[:200]})
    return {"tcds": results}


# ---------------------------------------------------------------------------
# static frontend (production build copied to backend/static)
# ---------------------------------------------------------------------------
STATIC_DIR = (Path(__file__).resolve().parent / "static").resolve()
if (STATIC_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")


@app.get("/embed/{embed_id}")
def serve_embed(embed_id: str):
    index = STATIC_DIR / "index.html"
    if not index.exists():
        return JSONResponse(status_code=404, content={"detail": "Frontend not built."})
    e = storage.get_embed(embed_id) if re.fullmatch(r"emb_[A-Za-z0-9_-]{10,64}", embed_id) else None
    origins = " ".join(e["allowed_origins"]) if e and e["allowed_origins"] else "*"
    return FileResponse(index, headers={"Content-Security-Policy": f"frame-ancestors 'self' {origins}"})


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found")
    candidate = (STATIC_DIR / full_path).resolve()
    if full_path and candidate.is_file() and STATIC_DIR in candidate.parents:
        return FileResponse(candidate)
    index = STATIC_DIR / "index.html"
    if index.exists():
        return FileResponse(index)
    return JSONResponse(status_code=404, content={"detail": "Frontend not built. Run the Vite dev server."})


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8000)
