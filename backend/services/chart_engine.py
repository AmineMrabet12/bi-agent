"""Declarative chart engine.

Claude designs charts as JSON specs (CHART_SPEC_SCHEMA). This module turns a spec
into chart-ready data with pandas only. It replaces the previous approach of
`exec()`-ing Python written by the model, which let anyone who could influence
the prompt (e.g. via a crafted CSV header) run code on the server.
"""
from __future__ import annotations

import math
import re
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

CHART_TYPES = [
    "kpi", "bar", "horizontal_bar", "stacked_bar", "line", "area",
    "donut", "pie", "scatter", "histogram", "heatmap", "table", "funnel",
]
AGGS = ["sum", "mean", "median", "min", "max", "count", "count_distinct", "none"]
SOURCES = ["data", "missing_by_column", "column_types", "quality_scores", "duplicates"]
GRAINS = ["none", "day", "week", "month", "quarter", "year"]
SORTS = ["none", "x_asc", "x_desc", "value_desc", "value_asc"]
OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "contains"]
FORMATS = ["number", "compact", "currency", "percent"]
PALETTES = ["brand", "ocean", "sunset", "forest", "mono", "vivid"]
HIGHLIGHTS = ["none", "max", "min", "last"]

MAX_SERIES = 8

# JSON schema used with Claude structured outputs. Every property is required so
# the model always states its intent explicitly ("" / "none" mean "not used").
CHART_SPEC_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "id": {"type": "string"},
        "title": {"type": "string"},
        "description": {"type": "string"},
        "insight": {"type": "string"},
        "type": {"type": "string", "enum": CHART_TYPES},
        "source": {"type": "string", "enum": SOURCES},
        "x": {"type": "string"},
        "series_by": {"type": "string"},
        "metrics": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "column": {"type": "string"},
                    "agg": {"type": "string", "enum": AGGS},
                    "label": {"type": "string"},
                },
                "required": ["column", "agg", "label"],
                "additionalProperties": False,
            },
        },
        "time_grain": {"type": "string", "enum": GRAINS},
        "filters": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "column": {"type": "string"},
                    "op": {"type": "string", "enum": OPS},
                    "value": {"type": "string"},
                },
                "required": ["column", "op", "value"],
                "additionalProperties": False,
            },
        },
        "sort": {"type": "string", "enum": SORTS},
        "limit": {"type": "integer"},
        "bins": {"type": "integer"},
        "value_format": {"type": "string", "enum": FORMATS},
        "currency": {"type": "string"},
        "palette": {"type": "string", "enum": PALETTES},
        "highlight": {"type": "string", "enum": HIGHLIGHTS},
        "span": {"type": "integer"},
        "forecast": {"type": "integer"},
    },
    "required": [
        "id", "title", "description", "insight", "type", "source", "x", "series_by",
        "metrics", "time_grain", "filters", "sort", "limit", "bins", "value_format",
        "currency", "palette", "highlight", "span", "forecast",
    ],
    "additionalProperties": False,
}

CHART_LIST_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {"charts": {"type": "array", "items": CHART_SPEC_SCHEMA}},
    "required": ["charts"],
    "additionalProperties": False,
}

SPEC_GUIDE = """CHART SPEC REFERENCE (you design charts; the server computes the numbers):
- type: kpi | bar | horizontal_bar | stacked_bar | line | area | donut | pie | scatter | histogram | heatmap | table | funnel
- source: "data" for the dataset. Data-quality sources expose virtual tables:
    missing_by_column -> columns: column, missing, missing_pct
    column_types      -> columns: type, columns   (number of columns per inferred type)
    quality_scores    -> columns: dimension, score (0-100: Completeness, Uniqueness, Validity, Consistency)
    duplicates        -> columns: status, rows     (Unique vs Duplicate rows)
- x: the dimension column (category or date). "" for kpi without trend.
    scatter: x is a numeric column. histogram: x is the numeric column to bin.
- series_by: optional second dimension (stacked_bar, line/area multi-series, heatmap rows). "" if unused.
- metrics: list of {column, agg, label}. agg: sum | mean | median | min | max | count | count_distinct | none.
    Use column "" with agg "count" for a row count. scatter uses agg "none" with the y column.
    kpi uses exactly one metric; give x a date column to add a trend sparkline and period-over-period delta.
- time_grain: none | day | week | month | quarter | year (only when x is a date).
- filters: [{column, op, value}], op: eq | neq | gt | gte | lt | lte | in | not_in | contains. For in/not_in, value is comma-separated.
- sort: none | x_asc | x_desc | value_desc | value_asc. Time series -> x_asc. Rankings -> value_desc.
- limit: max categories (0 = default). Keep bar/donut readable: 5-12 categories.
- bins: histogram bin count (0 = default 20).
- value_format: number | compact | currency | percent. currency: ISO code like "EUR" or "".
- palette: brand | ocean | sunset | forest | mono | vivid. highlight: none | max | min | last.
- span: 1 (half width) or 2 (full width). KPIs are always 1.
- forecast: number of future periods to project on a time-series line/area/bar (0 = none, max 24). Use it only
    when the user asks for a forecast or projection and the history has at least 8 periods.
- insight: one sentence, the business takeaway a viewer should get from the chart.
Use ONLY column names that exist exactly as listed. Never invent columns."""


class ChartError(ValueError):
    pass


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def to_json_value(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating, float)):
        f = float(v)
        return None if (math.isnan(f) or math.isinf(f)) else round(f, 6)
    if isinstance(v, (np.bool_,)):
        return bool(v)
    if isinstance(v, (pd.Timestamp,)):
        return None if pd.isna(v) else v.isoformat()
    if isinstance(v, pd.Period):
        return str(v)
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(v, (str, int, bool)):
        return v
    return str(v)


def _resolve_column(df: pd.DataFrame, name: str) -> str:
    if name in df.columns:
        return name
    lowered = {str(c).lower().strip(): c for c in df.columns}
    key = str(name).lower().strip()
    if key in lowered:
        return lowered[key]
    raise ChartError(f"Unknown column '{name}'")


def _as_datetime(series: pd.Series) -> Optional[pd.Series]:
    if pd.api.types.is_datetime64_any_dtype(series):
        return series
    if series.dtype == object or pd.api.types.is_string_dtype(series):
        sample = series.dropna().astype(str).head(200)
        if sample.empty or not sample.str.contains(r"\d", regex=True).all():
            return None
        parsed = pd.to_datetime(series, errors="coerce", format="mixed")
        if parsed.notna().mean() >= 0.8:
            return parsed
    return None


def _grain_labels(dt: pd.Series, grain: str) -> pd.Series:
    if grain == "day":
        return dt.dt.strftime("%Y-%m-%d")
    if grain == "week":
        return dt.dt.to_period("W").dt.start_time.dt.strftime("%Y-%m-%d")
    if grain == "month":
        return dt.dt.strftime("%Y-%m")
    if grain == "quarter":
        return dt.dt.to_period("Q").astype(str)
    if grain == "year":
        return dt.dt.strftime("%Y")
    return dt.dt.strftime("%Y-%m-%d")


_PERIOD_FREQ = {"day": "D", "week": "W", "month": "M", "quarter": "Q", "year": "Y"}


def _last_period_partial(dt: pd.Series, grain: str, min_coverage: float = 0.9) -> bool:
    """True when the data stops well before the end of its last time bucket."""
    valid = dt.dropna()
    freq = _PERIOD_FREQ.get(grain)
    if valid.empty or not freq or freq == "D":
        return False
    last = valid.max()
    period = last.to_period(freq)
    start, end = period.start_time, period.end_time
    total = (end - start).total_seconds()
    covered = (last.normalize() + pd.Timedelta(days=1) - start).total_seconds()
    return total > 0 and covered / total < min_coverage


def _auto_grain(dt: pd.Series) -> str:
    valid = dt.dropna()
    if valid.empty:
        return "month"
    span_days = (valid.max() - valid.min()).days
    if span_days <= 62:
        return "day"
    if span_days <= 365 * 2:
        return "month"
    if span_days <= 365 * 6:
        return "quarter"
    return "year"


def _coerce_filter_value(series: pd.Series, raw: str) -> Any:
    if pd.api.types.is_numeric_dtype(series):
        try:
            return float(raw)
        except ValueError:
            raise ChartError(f"Filter value '{raw}' is not numeric")
    if pd.api.types.is_datetime64_any_dtype(series):
        return pd.to_datetime(raw, errors="coerce")
    return raw


def _apply_filters(df: pd.DataFrame, filters: List[Dict[str, Any]]) -> pd.DataFrame:
    for f in filters or []:
        col = _resolve_column(df, f.get("column", ""))
        op = f.get("op", "eq")
        raw = str(f.get("value", ""))
        s = df[col]
        if op in ("in", "not_in"):
            values = [v.strip() for v in raw.split(",") if v.strip()]
            mask = s.astype(str).isin(values)
            df = df[mask] if op == "in" else df[~mask]
            continue
        if op == "contains":
            df = df[s.astype(str).str.contains(raw, case=False, regex=False, na=False)]
            continue
        val = _coerce_filter_value(s, raw)
        if not pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_datetime64_any_dtype(s):
            s = s.astype(str)
        ops = {
            "eq": s == val, "neq": s != val, "gt": s > val,
            "gte": s >= val, "lt": s < val, "lte": s <= val,
        }
        if op not in ops:
            raise ChartError(f"Unsupported filter op '{op}'")
        df = df[ops[op]]
    return df


def _aggregate(grouped, column: Optional[str], agg: str) -> pd.Series:
    if agg == "count" or not column:
        return grouped.size()
    sel = grouped[column]
    if agg == "count_distinct":
        return sel.nunique()
    if agg in ("sum", "mean", "median", "min", "max"):
        return getattr(sel, agg)(numeric_only=False) if agg in ("min", "max") else getattr(sel, agg)()
    raise ChartError(f"Unsupported aggregation '{agg}'")


def _scalar(df: pd.DataFrame, column: Optional[str], agg: str) -> Any:
    if agg == "count" or not column:
        return len(df)
    s = df[column]
    if agg == "count_distinct":
        return s.nunique()
    if agg in ("sum", "mean", "median", "min", "max"):
        if not pd.api.types.is_numeric_dtype(s):
            s = pd.to_numeric(s, errors="coerce")
        return getattr(s, agg)()
    raise ChartError(f"Unsupported aggregation '{agg}'")


def _ensure_numeric(df: pd.DataFrame, col: str, agg: str) -> pd.DataFrame:
    if agg in ("sum", "mean", "median") and not pd.api.types.is_numeric_dtype(df[col]):
        df = df.copy()
        df[col] = pd.to_numeric(df[col], errors="coerce")
    return df


# ---------------------------------------------------------------------------
# virtual data-quality sources
# ---------------------------------------------------------------------------
def quality_scores(df: pd.DataFrame) -> Dict[str, float]:
    n = max(len(df), 1)
    cells = max(df.size, 1)
    completeness = 100 * (1 - df.isna().sum().sum() / cells)
    uniqueness = 100 * (1 - df.duplicated().sum() / n)
    # validity: share of object columns that look consistently typed
    validity_parts = []
    consistency_parts = []
    for col in df.columns:
        s = df[col].dropna()
        if s.empty:
            continue
        if s.dtype == object:
            as_str = s.astype(str)
            numeric_share = pd.to_numeric(as_str, errors="coerce").notna().mean()
            # a column that is mostly-but-not-entirely numeric is suspicious
            validity_parts.append(100 * (1 - min(numeric_share, 1 - numeric_share) * 2))
            stripped = as_str.str.strip().str.lower()
            variants = as_str.nunique()
            canonical = stripped.nunique()
            consistency_parts.append(100 * (canonical / variants) if variants else 100)
        else:
            validity_parts.append(100.0)
            consistency_parts.append(100.0)
    validity = float(np.mean(validity_parts)) if validity_parts else 100.0
    consistency = float(np.mean(consistency_parts)) if consistency_parts else 100.0
    return {
        "Completeness": round(float(completeness), 1),
        "Uniqueness": round(float(uniqueness), 1),
        "Validity": round(validity, 1),
        "Consistency": round(consistency, 1),
    }


def _virtual_source(df: pd.DataFrame, source: str) -> pd.DataFrame:
    if source == "missing_by_column":
        missing = df.isna().sum()
        return pd.DataFrame({
            "column": [str(c) for c in missing.index],
            "missing": missing.values.astype(int),
            "missing_pct": (missing.values / max(len(df), 1) * 100).round(2),
        })
    if source == "column_types":
        def kind(s: pd.Series) -> str:
            if pd.api.types.is_bool_dtype(s):
                return "Boolean"
            if pd.api.types.is_numeric_dtype(s):
                return "Numeric"
            if pd.api.types.is_datetime64_any_dtype(s) or _as_datetime(s) is not None:
                return "Date"
            return "Text"
        kinds = pd.Series([kind(df[c]) for c in df.columns])
        counts = kinds.value_counts()
        return pd.DataFrame({"type": counts.index, "columns": counts.values.astype(int)})
    if source == "quality_scores":
        scores = quality_scores(df)
        return pd.DataFrame({"dimension": list(scores.keys()), "score": list(scores.values())})
    if source == "duplicates":
        dup = int(df.duplicated().sum())
        return pd.DataFrame({"status": ["Unique", "Duplicate"], "rows": [len(df) - dup, dup]})
    return df


# ---------------------------------------------------------------------------
# public API
# ---------------------------------------------------------------------------
def normalize_spec(spec: Dict[str, Any], index: int = 0) -> Dict[str, Any]:
    """Fill defaults so specs from older clients or partial edits still work."""
    s = dict(spec or {})
    s.setdefault("id", f"chart_{index + 1}")
    s["id"] = re.sub(r"[^A-Za-z0-9_-]", "_", str(s["id"]))[:64] or f"chart_{index + 1}"
    s.setdefault("title", "Untitled chart")
    s.setdefault("description", "")
    s.setdefault("insight", "")
    if s.get("type") not in CHART_TYPES:
        s["type"] = "bar"
    if s.get("source") not in SOURCES:
        s["source"] = "data"
    s.setdefault("x", "")
    s.setdefault("series_by", "")
    s["metrics"] = [m for m in (s.get("metrics") or []) if isinstance(m, dict)] or [
        {"column": "", "agg": "count", "label": "Count"}
    ]
    for m in s["metrics"]:
        if m.get("agg") not in AGGS:
            m["agg"] = "sum"
        m.setdefault("column", "")
        m.setdefault("label", m["column"] or "Count")
    if s.get("time_grain") not in GRAINS:
        s["time_grain"] = "none"
    s["filters"] = [f for f in (s.get("filters") or []) if isinstance(f, dict)]
    if s.get("sort") not in SORTS:
        s["sort"] = "none"
    s["limit"] = int(s.get("limit") or 0)
    s["bins"] = int(s.get("bins") or 0)
    if s.get("value_format") not in FORMATS:
        s["value_format"] = "number"
    s.setdefault("currency", "")
    if s.get("palette") not in PALETTES:
        s["palette"] = "brand"
    if s.get("highlight") not in HIGHLIGHTS:
        s["highlight"] = "none"
    s["span"] = 1 if s["type"] == "kpi" else (2 if int(s.get("span") or 1) >= 2 else 1)
    try:
        s["forecast"] = max(0, min(int(s.get("forecast") or 0), 24))
    except (TypeError, ValueError):
        s["forecast"] = 0
    return s


def compute_chart(df: pd.DataFrame, spec: Dict[str, Any]) -> Dict[str, Any]:
    spec = normalize_spec(spec)
    base = _virtual_source(df, spec["source"])
    base = _apply_filters(base, spec["filters"])
    ctype = spec["type"]

    metrics = []
    for m in spec["metrics"]:
        col = _resolve_column(base, m["column"]) if m["column"] else None
        metrics.append((col, m["agg"], m.get("label") or (col or "Count")))

    if ctype == "kpi":
        data = _kpi(base, spec, metrics[0])
    elif ctype == "scatter":
        data = _scatter(base, spec, metrics[0])
    elif ctype == "histogram":
        data = _histogram(base, spec)
    elif ctype == "heatmap":
        data = _heatmap(base, spec, metrics[0])
    elif ctype == "table":
        data = _table(base, spec, metrics)
    else:
        data = _categorical(base, spec, metrics)
        if spec["forecast"] and data.get("temporal") and ctype in ("line", "area", "bar"):
            data["forecast"] = forecast_series(data, spec["time_grain"], spec["forecast"])
    return {**spec, "data": data}


def compute_charts(df: pd.DataFrame, specs: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[str]]:
    charts, errors = [], []
    seen_ids = set()
    for i, raw in enumerate(specs or []):
        try:
            spec = normalize_spec(raw, i)
            if spec["id"] in seen_ids:
                spec["id"] = f"{spec['id']}_{i}"
            seen_ids.add(spec["id"])
            charts.append(compute_chart(df, spec))
        except (ChartError, KeyError, TypeError, ValueError) as e:
            errors.append(f"{(raw or {}).get('title', f'Chart {i + 1}')}: {e}")
    return charts, errors


# ---------------------------------------------------------------------------
# chart kinds
# ---------------------------------------------------------------------------
def _dimension(base: pd.DataFrame, spec: Dict[str, Any], col: str) -> Tuple[pd.Series, bool]:
    """Return the grouping key series and whether it is temporal."""
    s = base[col]
    dt = _as_datetime(s)
    if dt is not None and (spec["time_grain"] != "none" or s.nunique() > 24 or spec["type"] in ("line", "area")):
        grain = spec["time_grain"] if spec["time_grain"] != "none" else _auto_grain(dt)
        spec["time_grain"] = grain
        return _grain_labels(dt, grain), True
    return s.astype(str).where(s.notna(), "(blank)"), False


def _categorical(base: pd.DataFrame, spec: Dict[str, Any], metrics) -> Dict[str, Any]:
    if not spec["x"]:
        raise ChartError("This chart type needs an x column")
    x_col = _resolve_column(base, spec["x"])
    key, temporal = _dimension(base, spec, x_col)
    work = base.assign(__x=key)
    for col, agg, _ in metrics:
        if col:
            work = _ensure_numeric(work, col, agg)

    series_col = _resolve_column(base, spec["series_by"]) if spec["series_by"] else None
    sort = spec["sort"]
    if sort == "none":
        sort = "x_asc" if temporal else "value_desc"
    default_limit = 500 if temporal else (8 if spec["type"] in ("donut", "pie") else 12)
    limit = max(1, min(spec["limit"] or default_limit, 500 if temporal else 50))

    if series_col and spec["type"] not in ("donut", "pie", "funnel"):
        col, agg, _ = metrics[0]
        work = work.assign(__s=work[series_col].astype(str).where(work[series_col].notna(), "(blank)"))
        top_series = _aggregate(work.groupby("__s"), col, agg).sort_values(ascending=False).head(MAX_SERIES).index
        work = work[work["__s"].isin(top_series)]
        pivot = _aggregate(work.groupby(["__x", "__s"]), col, agg).unstack("__s").fillna(0)
        totals = pivot.sum(axis=1)
        order = _order(pivot.index, totals, sort)[:limit]
        pivot = pivot.loc[order]
        series = [{"name": str(name), "values": [to_json_value(v) for v in pivot[name].tolist()]}
                  for name in top_series if name in pivot.columns]
        labels = [str(l) for l in pivot.index]
        return {"labels": labels, "series": series, "temporal": temporal,
                "partial_last": _partial_last(base, x_col, spec, labels, temporal)}

    grouped = work.groupby("__x")
    frames = {label: _aggregate(grouped, col, agg) for col, agg, label in metrics[:4]}
    table = pd.DataFrame(frames).fillna(0)
    first = table.iloc[:, 0]
    order = _order(table.index, first, sort)
    if spec["type"] in ("donut", "pie") and len(order) > limit:
        keep = order[: limit - 1]
        other = table.drop(index=keep).sum()
        table = pd.concat([table.loc[keep], pd.DataFrame([other], index=["Other"])])
    else:
        table = table.loc[order[:limit]]
    series = [{"name": str(c), "values": [to_json_value(v) for v in table[c].tolist()]} for c in table.columns]
    labels = [str(l) for l in table.index]
    return {"labels": labels, "series": series, "temporal": temporal,
            "partial_last": _partial_last(base, x_col, spec, labels, temporal)}


# ---------------------------------------------------------------------------
# Forecasting: Holt's linear exponential smoothing with a widening interval
# ---------------------------------------------------------------------------
def _holt(values: np.ndarray, alpha: float, beta: float) -> Tuple[float, float, float]:
    level, trend = values[0], values[1] - values[0]
    sse = 0.0
    for v in values[1:]:
        pred = level + trend
        sse += (v - pred) ** 2
        new_level = alpha * v + (1 - alpha) * pred
        trend = beta * (new_level - level) + (1 - beta) * trend
        level = new_level
    return level, trend, sse


def _next_labels(last: str, grain: str, periods: int) -> List[str]:
    freq = _PERIOD_FREQ.get(grain, "D")
    try:
        start = pd.Period(last, freq=freq) if grain != "week" else pd.Period(pd.Timestamp(last), freq="W")
    except (ValueError, TypeError):
        return [f"+{i}" for i in range(1, periods + 1)]
    out = []
    for i in range(1, periods + 1):
        p = start + i
        if grain == "week":
            out.append(p.start_time.strftime("%Y-%m-%d"))
        elif grain == "month":
            out.append(p.strftime("%Y-%m"))
        elif grain == "quarter":
            out.append(str(p))
        elif grain == "year":
            out.append(p.strftime("%Y"))
        else:
            out.append(p.strftime("%Y-%m-%d"))
    return out


def forecast_series(data: Dict[str, Any], grain: str, periods: int) -> Optional[Dict[str, Any]]:
    """Project each series `periods` steps ahead. The partial last period is left out of the fit."""
    labels = list(data.get("labels") or [])
    usable = len(labels) - (1 if data.get("partial_last") else 0)
    if usable < 6:
        return None
    out_series = []
    for s in data.get("series", []):
        y = np.array([float(v or 0) for v in s["values"][:usable]], dtype=float)
        best = None
        for a in (0.2, 0.4, 0.6, 0.8):
            for b in (0.05, 0.15, 0.3):
                level, trend, sse = _holt(y, a, b)
                if best is None or sse < best[2]:
                    best = (level, trend, sse)
        level, trend, sse = best  # type: ignore[misc]
        sigma = float(np.sqrt(sse / max(len(y) - 2, 1)))
        values, lower, upper = [], [], []
        for h in range(1, periods + 1):
            v = float(level + h * trend)
            width = float(1.96 * sigma * np.sqrt(h))
            if (y >= 0).all():
                v = max(v, 0.0)
            values.append(round(v, 4))
            lower.append(round(max(v - width, 0.0) if (y >= 0).all() else v - width, 4))
            upper.append(round(v + width, 4))
        out_series.append({"name": s["name"], "values": values, "lower": lower, "upper": upper})
    return {"labels": _next_labels(labels[usable - 1], grain, periods), "series": out_series,
            "from_index": usable - 1, "method": "holt", "interval": 0.95}


def apply_scenario(df: pd.DataFrame, scenario: Optional[Dict[str, Any]]) -> pd.DataFrame:
    """What-if: scale one numeric column by a percentage (e.g. price +10%)."""
    if not scenario or not scenario.get("column"):
        return df
    col = _resolve_column(df, str(scenario["column"]))
    pct = float(scenario.get("change_pct") or 0)
    if not -100 <= pct <= 1000:
        raise ChartError("The change must be between -100% and +1000%")
    numeric = pd.to_numeric(df[col], errors="coerce")
    if numeric.notna().sum() == 0:
        raise ChartError(f"Column '{col}' is not numeric")
    out = df.copy()
    out[col] = numeric * (1 + pct / 100.0)
    return out


def _partial_last(base: pd.DataFrame, x_col: str, spec: Dict[str, Any], labels: List[str], temporal: bool) -> bool:
    """Flag a trailing time bucket that the data only partly covers (drawn dashed)."""
    if not temporal or len(labels) < 3:
        return False
    dt = _as_datetime(base[x_col])
    if dt is None or dt.dropna().empty:
        return False
    grain = spec["time_grain"]
    last_label = str(_grain_labels(pd.Series([dt.max()]), grain).iloc[0])
    return labels[-1] == last_label and _last_period_partial(dt, grain)


def _order(index: pd.Index, values: pd.Series, sort: str) -> List[Any]:
    if sort == "x_asc":
        return sorted(index, key=_natural_key)
    if sort == "x_desc":
        return sorted(index, key=_natural_key, reverse=True)
    if sort == "value_asc":
        return list(values.sort_values(ascending=True).index)
    return list(values.sort_values(ascending=False).index)


def _natural_key(v: Any):
    try:
        return (0, float(v), "")
    except (TypeError, ValueError):
        return (1, 0.0, str(v))


def _kpi(base: pd.DataFrame, spec: Dict[str, Any], metric) -> Dict[str, Any]:
    col, agg, label = metric
    if col:
        base = _ensure_numeric(base, col, agg)
    value = _scalar(base, col, agg)
    out: Dict[str, Any] = {"value": to_json_value(value), "label": label}
    if spec["x"]:
        try:
            x_col = _resolve_column(base, spec["x"])
            dt = _as_datetime(base[x_col])
            if dt is not None:
                grain = spec["time_grain"] if spec["time_grain"] != "none" else _auto_grain(dt)
                keys = _grain_labels(dt, grain)
                trend = _aggregate(base.assign(__x=keys).groupby("__x"), col, agg).sort_index()
                # A last period that is only partly covered by the data (e.g. 3 days of
                # the current month) would produce a misleading -90% delta: compare
                # complete periods only.
                if len(trend) >= 3 and _last_period_partial(dt, grain):
                    trend = trend.iloc[:-1]
                    out["partial_period_excluded"] = True
                trend = trend.tail(24)
                out["spark"] = [to_json_value(v) for v in trend.tolist()]
                out["spark_labels"] = [str(l) for l in trend.index]
                if len(trend) >= 2 and trend.iloc[-2]:
                    out["previous"] = to_json_value(trend.iloc[-2])
                    out["delta_pct"] = to_json_value((trend.iloc[-1] - trend.iloc[-2]) / abs(trend.iloc[-2]) * 100)
                    out["period"] = str(trend.index[-1])
        except ChartError:
            pass
    return out


def _scatter(base: pd.DataFrame, spec: Dict[str, Any], metric) -> Dict[str, Any]:
    x_col = _resolve_column(base, spec["x"])
    y_col = metric[0]
    if not y_col:
        raise ChartError("Scatter needs a y column in metrics")
    xs = pd.to_numeric(base[x_col], errors="coerce")
    ys = pd.to_numeric(base[y_col], errors="coerce")
    pts = pd.DataFrame({"x": xs, "y": ys})
    if spec["series_by"]:
        s_col = _resolve_column(base, spec["series_by"])
        pts["g"] = base[s_col].astype(str)
    pts = pts.dropna(subset=["x", "y"])
    if len(pts) > 1500:
        pts = pts.sample(1500, random_state=7)
    points = [{"x": to_json_value(r.x), "y": to_json_value(r.y), **({"g": r.g} if "g" in pts else {})}
              for r in pts.itertuples()]
    corr = to_json_value(xs.corr(ys)) if len(pts) > 2 else None
    return {"points": points, "x_label": str(x_col), "y_label": metric[2], "correlation": corr}


def _histogram(base: pd.DataFrame, spec: Dict[str, Any]) -> Dict[str, Any]:
    x_col = _resolve_column(base, spec["x"])
    values = pd.to_numeric(base[x_col], errors="coerce").dropna()
    if values.empty:
        raise ChartError(f"Column '{x_col}' has no numeric values")
    bins = max(3, min(spec["bins"] or 20, 60))
    counts, edges = np.histogram(values, bins=bins)
    labels = [f"{_fmt_edge(edges[i])}–{_fmt_edge(edges[i + 1])}" for i in range(len(counts))]
    return {
        "labels": labels,
        "series": [{"name": "Count", "values": [int(c) for c in counts]}],
        "stats": {"mean": to_json_value(values.mean()), "median": to_json_value(values.median())},
        "temporal": False,
    }


def _fmt_edge(v: float) -> str:
    av = abs(v)
    if av >= 1e6:
        return f"{v / 1e6:.1f}M"
    if av >= 1e3:
        return f"{v / 1e3:.1f}k"
    return f"{v:.0f}" if av >= 10 else f"{v:.2f}"


def _heatmap(base: pd.DataFrame, spec: Dict[str, Any], metric) -> Dict[str, Any]:
    if not spec["x"] or not spec["series_by"]:
        raise ChartError("Heatmap needs x and series_by")
    x_col = _resolve_column(base, spec["x"])
    y_col = _resolve_column(base, spec["series_by"])
    col, agg, _ = metric
    if col:
        base = _ensure_numeric(base, col, agg)
    xkey, _ = _dimension(base, spec, x_col)
    work = base.assign(__x=xkey, __y=base[y_col].astype(str))
    top_x = work["__x"].value_counts().head(spec["limit"] or 16).index
    top_y = work["__y"].value_counts().head(12).index
    work = work[work["__x"].isin(top_x) & work["__y"].isin(top_y)]
    grid = _aggregate(work.groupby(["__y", "__x"]), col, agg).unstack("__x").fillna(0)
    grid = grid[sorted(grid.columns, key=_natural_key)]
    return {
        "x_labels": [str(c) for c in grid.columns],
        "y_labels": [str(i) for i in grid.index],
        "values": [[to_json_value(v) for v in row] for row in grid.values.tolist()],
    }


def _table(base: pd.DataFrame, spec: Dict[str, Any], metrics) -> Dict[str, Any]:
    limit = max(1, min(spec["limit"] or 15, 100))
    if spec["x"]:
        x_col = _resolve_column(base, spec["x"])
        key, temporal = _dimension(base, spec, x_col)
        work = base.assign(__x=key)
        cols = {}
        for col, agg, label in metrics[:6]:
            if col:
                work = _ensure_numeric(work, col, agg)
            cols[label] = _aggregate(work.groupby("__x"), col, agg)
        t = pd.DataFrame(cols).fillna(0)
        sort = spec["sort"] if spec["sort"] != "none" else ("x_asc" if temporal else "value_desc")
        t = t.loc[_order(t.index, t.iloc[:, 0], sort)[:limit]]
        return {
            "columns": [str(x_col)] + [str(c) for c in t.columns],
            "rows": [[str(idx)] + [to_json_value(v) for v in row] for idx, row in zip(t.index, t.values.tolist())],
        }
    cols = [c for c, _, _ in metrics if c] or list(base.columns[:6])
    t = base[cols].head(limit)
    return {"columns": [str(c) for c in cols],
            "rows": [[to_json_value(v) for v in row] for row in t.values.tolist()]}
