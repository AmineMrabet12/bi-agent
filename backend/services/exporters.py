"""Export a dashboard to Power BI (PBIP project -> .pbix) and Amazon QuickSight.

Both exports are generated from the same declarative chart specs the in-app
dashboard uses, so what the client sees in Agent BI is what they get in their
BI tool.

Power BI: .pbix is a closed binary format (it embeds a compiled VertiPaq model),
so it cannot be written from scratch reliably. We produce a Power BI Project
(.pbip: model.bim + report.json, Microsoft's documented text format) which Power
BI Desktop opens directly and saves as .pbix with File > Save as.

QuickSight: we produce the JSON payloads for the QuickSight API
(create-data-source / create-data-set / create-analysis / create-dashboard) plus
a deploy script that uploads the data to S3 and runs them with the AWS CLI.
"""
from __future__ import annotations

import base64
import io
import json
import re
import uuid
import zipfile
import zlib
from typing import Any, Dict, List, Optional, Tuple

import pandas as pd

from services.chart_engine import _as_datetime, normalize_spec

EMBED_ROW_LIMIT = 50_000


# ---------------------------------------------------------------------------
# shared helpers
# ---------------------------------------------------------------------------
def _slug(name: str, fallback: str = "Dashboard") -> str:
    s = re.sub(r"[^A-Za-z0-9 _-]", "", name or "").strip()
    return (s or fallback)[:60]


def _typed_frame(df: pd.DataFrame) -> Tuple[pd.DataFrame, Dict[str, str]]:
    """Return a copy with date-like text parsed, and a logical type per column."""
    out = df.copy()
    kinds: Dict[str, str] = {}
    for col in out.columns:
        s = out[col]
        if pd.api.types.is_bool_dtype(s):
            kinds[col] = "boolean"
        elif pd.api.types.is_integer_dtype(s):
            kinds[col] = "int"
        elif pd.api.types.is_numeric_dtype(s):
            kinds[col] = "decimal"
        elif pd.api.types.is_datetime64_any_dtype(s):
            kinds[col] = "datetime"
        else:
            dt = _as_datetime(s)
            if dt is not None:
                out[col] = dt
                kinds[col] = "datetime"
            else:
                kinds[col] = "string"
    return out, kinds


def _csv_bytes(df: pd.DataFrame) -> bytes:
    out = df.copy()
    for col in out.columns:
        if pd.api.types.is_datetime64_any_dtype(out[col]):
            out[col] = out[col].dt.strftime("%Y-%m-%dT%H:%M:%S")
    return out.to_csv(index=False).encode("utf-8")


def _specs(charts: List[Dict[str, Any]], columns: List[str]) -> List[Dict[str, Any]]:
    """Keep only charts that read the dataset and reference existing columns."""
    result = []
    for i, c in enumerate(charts or []):
        spec = normalize_spec({k: v for k, v in c.items() if k != "data"}, i)
        if spec["source"] != "data":
            continue
        used = [spec["x"], spec["series_by"]] + [m["column"] for m in spec["metrics"]] + [f["column"] for f in spec["filters"]]
        if all((not u) or u in columns for u in used):
            result.append(spec)
    return result


# ---------------------------------------------------------------------------
# Power BI
# ---------------------------------------------------------------------------
_PBI_TYPES = {"int": "int64", "decimal": "double", "datetime": "dateTime", "boolean": "boolean", "string": "string"}
_M_TYPES = {"int": "Int64.Type", "decimal": "type number", "datetime": "type datetime", "boolean": "type logical", "string": "type text"}
_DAX_AGG = {"sum": "SUM", "mean": "AVERAGE", "median": "MEDIAN", "min": "MIN", "max": "MAX", "count_distinct": "DISTINCTCOUNT"}
_VISUAL = {
    "bar": "clusteredColumnChart", "stacked_bar": "stackedColumnChart", "horizontal_bar": "clusteredBarChart",
    "line": "lineChart", "area": "areaChart", "donut": "donutChart", "pie": "pieChart", "funnel": "funnel",
    "scatter": "scatterChart", "table": "tableEx", "kpi": "card", "heatmap": "pivotTable", "histogram": "clusteredColumnChart",
}
_GRAIN_FMT = {"day": "yyyy-MM-dd", "week": "yyyy-\"W\"ww", "month": "yyyy-MM", "quarter": "yyyy-\"Q\"q", "year": "yyyy"}


def _dax_col(table: str, col: str) -> str:
    return f"'{table.replace(chr(39), chr(39) * 2)}'[{col.replace(']', ']]')}]"


def _dax_literal(value: str, kind: str) -> str:
    if kind in ("int", "decimal"):
        try:
            return repr(float(value))
        except ValueError:
            pass
    return '"' + value.replace('"', '""') + '"'


def _m_string(s: str) -> str:
    return '"' + s.replace('"', '""') + '"'


def _m_identifier(s: str) -> str:
    return "#" + _m_string(s)


class _PBIModel:
    def __init__(self, table: str, kinds: Dict[str, str]):
        self.table = table
        self.kinds = kinds
        self.measures: Dict[str, str] = {}  # name -> DAX
        self.calc_columns: Dict[str, Tuple[str, str]] = {}  # name -> (dax, dataType)

    def measure(self, column: str, agg: str, label: str, filters: List[Dict[str, Any]]) -> str:
        if agg in ("count", "none") and not column:
            expr = f"COUNTROWS('{self.table}')"
        elif agg == "count":
            expr = f"COUNT({_dax_col(self.table, column)})"
        elif agg == "none":
            expr = f"SUM({_dax_col(self.table, column)})"
        else:
            expr = f"{_DAX_AGG.get(agg, 'SUM')}({_dax_col(self.table, column)})"
        preds = [p for p in (self._predicate(f) for f in filters) if p]
        if preds:
            expr = f"CALCULATE({expr}, {', '.join(preds)})"
        name = (label or column or "Rows").strip()[:80] or "Value"
        # Power BI names are case-insensitive and shared between columns and measures.
        columns = {c.lower() for c in self.kinds} | {c.lower() for c in self.calc_columns} | {"row id"}
        if name.lower() in columns:
            name = f"{name} ({'rows' if not column else agg.replace('_', ' ')})"
        base, n = name, 2
        def clash(nm: str) -> bool:
            same = next((k for k in self.measures if k.lower() == nm.lower()), None)
            return nm.lower() in columns or (same is not None and self.measures[same] != expr)
        while clash(name):
            name = f"{base} ({n})"
            n += 1
        existing = next((k for k in self.measures if k.lower() == name.lower()), None)
        if existing:
            return existing
        self.measures[name] = expr
        return name

    def _predicate(self, f: Dict[str, Any]) -> Optional[str]:
        col, op, val = f.get("column"), f.get("op"), str(f.get("value", ""))
        if col not in self.kinds:
            return None
        ref, kind = _dax_col(self.table, col), self.kinds[col]
        if op in ("in", "not_in"):
            items = ", ".join(_dax_literal(v.strip(), kind) for v in val.split(",") if v.strip())
            return f"{'NOT ' if op == 'not_in' else ''}{ref} IN {{{items}}}"
        if op == "contains":
            return f"CONTAINSSTRING({ref}, {_dax_literal(val, 'string')})"
        sym = {"eq": "=", "neq": "<>", "gt": ">", "gte": ">=", "lt": "<", "lte": "<="}.get(op)
        return f"{ref} {sym} {_dax_literal(val, kind)}" if sym else None

    def grain_column(self, column: str, grain: str) -> str:
        if self.kinds.get(column) != "datetime" or grain in ("none", ""):
            return column
        name = f"{column} ({grain})"
        self.calc_columns[name] = (f"FORMAT({_dax_col(self.table, column)}, \"{_GRAIN_FMT[grain]}\")", "string")
        return name

    def bin_column(self, column: str, df: pd.DataFrame, bins: int) -> str:
        values = pd.to_numeric(df[column], errors="coerce").dropna()
        lo, hi = (float(values.min()), float(values.max())) if not values.empty else (0.0, 1.0)
        width = (hi - lo) / max(bins, 1) or 1.0
        name = f"{column} (bins)"
        self.calc_columns[name] = (f"FLOOR({_dax_col(self.table, column)} - {lo!r}, {width!r}) + {lo!r}", "double")
        return name


# Microsoft's published JSON schemas for the PBIR report format.
_PBIR_SCHEMA = "https://developer.microsoft.com/json-schemas/fabric/item/report/definition/"


def _pbi_visual(model: _PBIModel, spec: Dict[str, Any], df: pd.DataFrame, pos: Dict[str, float], z: int) -> Dict[str, Any]:
    """One PBIR visual.json (schema: visualContainer)."""
    t = model.table
    ctype = spec["type"]
    vtype = _VISUAL.get(ctype, "clusteredColumnChart")
    m = spec["metrics"]
    x = spec["x"]
    grain = spec["time_grain"] if spec["time_grain"] != "none" else ("month" if x and model.kinds.get(x) == "datetime" else "none")

    categories: List[str] = []
    series: List[str] = []
    measures: List[str] = []
    projections: Dict[str, List[str]] = {}

    if ctype == "histogram" and x:
        categories = [model.bin_column(x, df, spec["bins"] or 20)]
        measures = [model.measure("", "count", "Rows", spec["filters"])]
    elif ctype == "scatter":
        measures = [model.measure(x, "sum", x, []), model.measure(m[0]["column"], "sum", m[0]["label"] or m[0]["column"], [])]
        categories = ["Row ID"]
    else:
        if x:
            categories = [model.grain_column(x, grain)]
        if spec["series_by"]:
            series = [spec["series_by"]]
        for metric in (m[:1] if ctype in ("kpi", "donut", "pie", "funnel") else m[:4]):
            measures.append(model.measure(metric["column"], metric["agg"], metric["label"], spec["filters"]))

    def qref(name: str) -> str:
        return f"{t}.{name}"

    # Role buckets per visual type (Power BI's own role names).
    if vtype == "card":
        projections = {"Values": [measures[0]]}
    elif vtype == "scatterChart":
        # "Category" is the scatter chart's Values bucket: one point per row.
        projections = {"Category": [categories[0]], "X": [measures[0]], "Y": [measures[1]]}
    elif vtype == "tableEx":
        projections = {"Values": categories + series + measures}
    elif vtype == "pivotTable":
        projections = {"Rows": series, "Columns": categories, "Values": measures}
    else:
        projections = {"Category": categories, "Y": measures}
        if series and vtype not in ("donutChart", "pieChart", "funnel"):
            projections["Series"] = series

    measure_names = set(measures)

    def field(n: str) -> Dict[str, Any]:
        kind = "Measure" if n in measure_names else "Column"
        return {kind: {"Expression": {"SourceRef": {"Entity": t}}, "Property": n}}

    query_state = {
        role: {"projections": [
            {"field": field(n), "queryRef": qref(n), "nativeQueryRef": n, **({"active": True} if role == "Category" else {})}
            for n in dict.fromkeys(names)
        ]}
        for role, names in projections.items() if names
    }
    title = spec["title"].replace("'", "''")
    return {
        "$schema": _PBIR_SCHEMA + "visualContainer/2.4.0/schema.json",
        "name": uuid.uuid4().hex[:20],
        "position": {"x": pos["x"], "y": pos["y"], "z": z * 1000, "width": pos["width"], "height": pos["height"], "tabOrder": z * 1000},
        "visual": {
            "visualType": vtype,
            "query": {"queryState": query_state},
            "visualContainerObjects": {"title": [{"properties": {
                "show": {"expr": {"Literal": {"Value": "true"}}},
                "text": {"expr": {"Literal": {"Value": f"'{title}'"}}},
            }}]},
            "drillFilterOtherVisuals": True,
        },
    }


def export_powerbi(df: pd.DataFrame, charts: List[Dict[str, Any]], title: str) -> bytes:
    name = _slug(title)
    table = "Data"
    typed, kinds = _typed_frame(df)
    typed = typed.reset_index(drop=True)
    model = _PBIModel(table, kinds)
    specs = _specs(charts, list(map(str, df.columns)))

    # ---- layout: KPI row then a two-column grid ----
    visuals, z, y = [], 0, 20.0
    page_w, gap = 1280.0, 20.0
    kpis = [s for s in specs if s["type"] == "kpi"]
    others = [s for s in specs if s["type"] != "kpi"]
    if kpis:
        per_row = 4
        w = (page_w - gap * (per_row + 1)) / per_row
        for i, spec in enumerate(kpis):
            col = i % per_row
            if i and col == 0:
                y += 140
            visuals.append(_pbi_visual(model, spec, typed, {"x": gap + col * (w + gap), "y": y, "width": w, "height": 120}, z))
            z += 1
        y += 140
    half = (page_w - gap * 3) / 2
    col = 0
    for spec in others:
        full = spec["span"] >= 2 or spec["type"] == "table"
        if full and col == 1:
            y += 380
            col = 0
        width = page_w - gap * 2 if full else half
        x = gap if (full or col == 0) else gap * 2 + half
        visuals.append(_pbi_visual(model, spec, typed, {"x": x, "y": y, "width": width, "height": 360}, z))
        z += 1
        if full:
            y += 380
        else:
            col = (col + 1) % 2
            if col == 0:
                y += 380
    page_h = max(720.0, y + (380 if col == 1 else 0) + 20)

    # ---- data: embedded (self-contained) or via CSV parameter ----
    type_pairs = ", ".join(f"{{{_m_string(c)}, {_M_TYPES[k]}}}" for c, k in kinds.items())
    if len(typed) <= EMBED_ROW_LIMIT:
        rows = [[None if pd.isna(v) else (v.strftime("%Y-%m-%dT%H:%M:%S") if isinstance(v, pd.Timestamp) else str(v))
                 for v in row] for row in typed.itertuples(index=False, name=None)]
        comp = zlib.compressobj(9, zlib.DEFLATED, -15)
        raw = comp.compress(json.dumps(rows, ensure_ascii=False).encode("utf-8")) + comp.flush()
        b64 = base64.b64encode(raw).decode("ascii")
        col_types = ", ".join(f"{_m_identifier(c)} = _t" for c in kinds)
        source = [
            "let",
            f"    Source = Table.FromRows(Json.Document(Binary.Decompress(Binary.FromText(\"{b64}\", BinaryEncoding.Base64), Compression.Deflate)), let _t = ((type nullable text) meta [Serialized.Text = true]) in type table [{col_types}]),",
        ]
    else:
        source = [
            "let",
            "    Source = Table.PromoteHeaders(Csv.Document(File.Contents(DataFilePath), [Delimiter=\",\", Encoding=65001, QuoteStyle=QuoteStyle.Csv]), [PromoteAllScalars=true]),",
        ]
    source += [
        f"    Typed = Table.TransformColumnTypes(Source, {{{type_pairs}}}, \"en-US\"),",
        "    Indexed = Table.AddIndexColumn(Typed, \"Row ID\", 1, 1, Int64.Type)",
        "in",
        "    Indexed",
    ]

    columns = [
        {"name": c, "dataType": _PBI_TYPES[k], "sourceColumn": c,
         "summarizeBy": "sum" if k in ("int", "decimal") else "none",
         **({"formatString": "yyyy-mm-dd"} if k == "datetime" else {})}
        for c, k in kinds.items()
    ] + [{"name": "Row ID", "dataType": "int64", "sourceColumn": "Row ID", "summarizeBy": "none", "isHidden": True}]
    columns += [{"type": "calculated", "name": n, "dataType": dt, "expression": dax, "isDataTypeInferred": False}
                for n, (dax, dt) in model.calc_columns.items()]

    tables = [{
        "name": table,
        "columns": columns,
        "measures": [{"name": n, "expression": e} for n, e in model.measures.items()],
        "partitions": [{"name": table, "mode": "import", "source": {"type": "m", "expression": source}}],
    }]
    expressions = []
    if len(typed) > EMBED_ROW_LIMIT:
        expressions.append({
            "name": "DataFilePath", "kind": "m",
            "expression": "\"C:\\\\AgentBI\\\\data.csv\" meta [IsParameterQuery=true, Type=\"Text\", IsParameterQueryRequired=true]",
        })

    model_bim = {
        "compatibilityLevel": 1567,
        "model": {
            "culture": "en-US",
            "dataAccessOptions": {"legacyRedirects": True, "returnErrorValuesAsNull": True},
            "defaultPowerBIDataSourceVersion": "powerBI_V3",
            "sourceQueryCulture": "en-US",
            "tables": tables,
            **({"expressions": expressions} if expressions else {}),
            "annotations": [{"name": "PBI_QueryOrder", "value": json.dumps([table])}],
        },
    }
    # ---- report: PBIR folder format (definition/), Power BI Desktop's default format ----
    page_name = "page" + uuid.uuid4().hex[:12]
    report_files: Dict[str, Any] = {
        "definition/version.json": {"$schema": _PBIR_SCHEMA + "versionMetadata/1.0.0/schema.json", "version": "2.0.0"},
        # No base theme is pinned: Power BI applies its default theme.
        "definition/report.json": {"$schema": _PBIR_SCHEMA + "report/3.3.0/schema.json", "themeCollection": {}},
        "definition/pages/pages.json": {"$schema": _PBIR_SCHEMA + "pagesMetadata/1.1.0/schema.json",
                                        "pageOrder": [page_name], "activePageName": page_name},
        f"definition/pages/{page_name}/page.json": {
            "$schema": _PBIR_SCHEMA + "page/2.1.0/schema.json",
            "name": page_name, "displayName": title[:100] or "Dashboard",
            "displayOption": "FitToWidth", "width": page_w, "height": page_h,
        },
    }
    for v in visuals:
        report_files[f"definition/pages/{page_name}/visuals/{v['name']}/visual.json"] = v

    measures_dax = "\n\n".join(f"[{n}] =\n    {e}" for n, e in model.measures.items())
    readme = f"""{title} - Power BI project
=====================================

Open `{name}.pbip` with a recent Power BI Desktop. The report uses the PBIR format (Power BI's
default project format); on older Desktop versions enable File > Options > Preview features >
"Store reports using enhanced metadata format (PBIR)". Then use File > Save as and pick
.pbix to get a classic Power BI file you can publish to the Power BI Service.

Contents
- {name}.pbip ............... project entry point
- {name}.SemanticModel/ ...... data model (table, types, {len(model.measures)} DAX measures)
- {name}.Report/ ............. report (PBIR): one page with {len(visuals)} visuals laid out like the Agent BI dashboard
- data.csv ................... the dataset used by the dashboard
- measures.dax ............... the measures, for copy/paste into an existing model

Data
{'The data is embedded in the model, so the project opens without any setup.' if len(typed) <= EMBED_ROW_LIMIT else 'The dataset is large, so the model reads data.csv. In Power BI: Transform data > Manage parameters > DataFilePath, set it to the full path of data.csv, then Refresh.'}

Notes
- Chart filters are converted to CALCULATE() filters inside measures.
- Histograms use a calculated "(bins)" column; time charts use calculated period columns.
- Colours follow the default Power BI theme; apply your corporate theme with View > Themes.
"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f"{name}.pbip", json.dumps({
            "version": "1.0",
            "artifacts": [{"report": {"path": f"{name}.Report"}}],
            "settings": {"enableAutoRecovery": True},
        }, indent=2))
        # version 4.0 = the report is stored as a PBIR definition/ folder
        z.writestr(f"{name}.Report/definition.pbir", json.dumps({
            "$schema": "https://developer.microsoft.com/json-schemas/fabric/item/report/definitionProperties/2.0.0/schema.json",
            "version": "4.0",
            "datasetReference": {"byPath": {"path": f"../{name}.SemanticModel"}},
        }, indent=2))
        for path, doc in report_files.items():
            z.writestr(f"{name}.Report/{path}", json.dumps(doc, indent=2, ensure_ascii=False))
        z.writestr(f"{name}.SemanticModel/definition.pbism", json.dumps({"version": "1.0", "settings": {}}, indent=2))
        z.writestr(f"{name}.SemanticModel/model.bim", json.dumps(model_bim, indent=2, ensure_ascii=False))
        z.writestr("data.csv", _csv_bytes(typed))
        z.writestr("measures.dax", measures_dax)
        z.writestr("README.txt", readme)
        z.writestr(".gitignore", "**/.pbi/localSettings.json\n**/.pbi/cache.abf\n")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Amazon QuickSight
# ---------------------------------------------------------------------------
_QS_TYPES = {"int": "INTEGER", "decimal": "DECIMAL", "datetime": "DATETIME", "boolean": "STRING", "string": "STRING"}
_QS_AGG = {"sum": "SUM", "mean": "AVERAGE", "median": "MEDIAN", "min": "MIN", "max": "MAX",
           "count": "COUNT", "count_distinct": "DISTINCT_COUNT", "none": "SUM"}
_QS_GRAIN = {"day": "DAY", "week": "WEEK", "month": "MONTH", "quarter": "QUARTER", "year": "YEAR"}
DS_ID = "agentbi"


class _QSFields:
    def __init__(self, kinds: Dict[str, str], first_col: str):
        self.kinds = kinds
        self.first_col = first_col
        self.n = 0

    def _id(self) -> str:
        self.n += 1
        return f"f{self.n}"

    def dim(self, col: str, grain: str = "none") -> Dict[str, Any]:
        ref = {"DataSetIdentifier": DS_ID, "ColumnName": col}
        kind = self.kinds.get(col, "string")
        if kind == "datetime":
            return {"DateDimensionField": {"FieldId": self._id(), "Column": ref,
                                           "DateGranularity": _QS_GRAIN.get(grain, "MONTH")}}
        if kind in ("int", "decimal"):
            return {"NumericalDimensionField": {"FieldId": self._id(), "Column": ref}}
        return {"CategoricalDimensionField": {"FieldId": self._id(), "Column": ref}}

    def measure(self, col: str, agg: str) -> Dict[str, Any]:
        col = col or self.first_col
        ref = {"DataSetIdentifier": DS_ID, "ColumnName": col}
        if self.kinds.get(col) in ("int", "decimal") and agg not in ("count", "count_distinct"):
            return {"NumericalMeasureField": {"FieldId": self._id(), "Column": ref,
                                              "AggregationFunction": {"SimpleNumericalAggregation": _QS_AGG[agg]}}}
        cat_agg = "DISTINCT_COUNT" if agg == "count_distinct" else "COUNT"
        return {"CategoricalMeasureField": {"FieldId": self._id(), "Column": ref, "AggregationFunction": cat_agg}}


def _qs_title(text: str) -> Dict[str, Any]:
    return {"Visibility": "VISIBLE", "FormatText": {"PlainText": text[:120]}}


def _qs_visual(f: _QSFields, spec: Dict[str, Any], vid: str) -> Optional[Dict[str, Any]]:
    ctype, x, m = spec["type"], spec["x"], spec["metrics"]
    grain = spec["time_grain"]
    title = _qs_title(spec["title"])
    desc = (spec.get("description") or "").strip()[:200]
    sub = ({"Visibility": "VISIBLE", "FormatText": {"PlainText": desc}} if desc
           else {"Visibility": "HIDDEN"})
    values = [f.measure(mm["column"], mm["agg"]) for mm in (m[:1] if ctype in ("kpi", "donut", "pie", "funnel") else m[:4])]
    cat = [f.dim(x, grain)] if x else []
    colors = [f.dim(spec["series_by"])] if spec["series_by"] else []

    if ctype in ("bar", "stacked_bar", "horizontal_bar"):
        wells = {"Category": cat, "Values": values, **({"Colors": colors} if colors else {})}
        return {"BarChartVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
            "FieldWells": {"BarChartAggregatedFieldWells": wells},
            "Orientation": "HORIZONTAL" if ctype == "horizontal_bar" else "VERTICAL",
            "BarsArrangement": "STACKED" if ctype == "stacked_bar" else "CLUSTERED"}}}
    if ctype in ("line", "area"):
        wells = {"Category": cat, "Values": values, **({"Colors": colors} if colors else {})}
        return {"LineChartVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
            "FieldWells": {"LineChartAggregatedFieldWells": wells}, "Type": "AREA" if ctype == "area" else "LINE"}}}
    if ctype in ("donut", "pie"):
        conf: Dict[str, Any] = {"FieldWells": {"PieChartAggregatedFieldWells": {"Category": cat, "Values": values}}}
        if ctype == "donut":
            conf["DonutOptions"] = {"ArcOptions": {"ArcThickness": "MEDIUM"}}
        return {"PieChartVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": conf}}
    if ctype == "funnel":
        return {"FunnelChartVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
            "FieldWells": {"FunnelChartAggregatedFieldWells": {"Category": cat, "Values": values}}}}}
    if ctype == "kpi":
        wells: Dict[str, Any] = {"Values": values}
        if x and f.kinds.get(x) == "datetime":
            wells["TrendGroups"] = [f.dim(x, grain if grain != "none" else "month")]
        return {"KPIVisual": {"VisualId": vid, "Title": title, "Subtitle": sub,
                              "ChartConfiguration": {"FieldWells": wells}}}
    if ctype == "scatter" and x and m[0]["column"]:
        wells = {"XAxis": [f.dim(x)], "YAxis": [f.dim(m[0]["column"])], **({"Category": colors} if colors else {})}
        return {"ScatterPlotVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
            "FieldWells": {"ScatterPlotUnaggregatedFieldWells": wells}}}}
    if ctype == "histogram" and x:
        return {"HistogramVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
            "FieldWells": {"HistogramAggregatedFieldWells": {"Values": [f.measure(x, "sum")]}},
            "BinOptions": {"SelectedBinType": "BIN_COUNT", "BinCount": {"Value": spec["bins"] or 20}}}}}
    if ctype == "heatmap" and x and spec["series_by"]:
        return {"HeatMapVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
            "FieldWells": {"HeatMapAggregatedFieldWells": {"Rows": colors, "Columns": cat, "Values": values}}}}}
    # table (and anything else) -> table visual
    return {"TableVisual": {"VisualId": vid, "Title": title, "Subtitle": sub, "ChartConfiguration": {
        "FieldWells": {"TableAggregatedFieldWells": {"GroupBy": cat + colors, "Values": values}}}}}


def _qs_filters(spec: Dict[str, Any], kinds: Dict[str, str], sheet_id: str, vid: str) -> List[Dict[str, Any]]:
    groups = []
    for i, flt in enumerate(spec["filters"]):
        col, op, val = flt["column"], flt["op"], str(flt["value"])
        ref = {"DataSetIdentifier": DS_ID, "ColumnName": col}
        fid = f"{vid}-flt{i}"
        numeric = kinds.get(col) in ("int", "decimal")
        if numeric and op in ("gt", "gte", "lt", "lte", "eq"):
            try:
                num = float(val)
            except ValueError:
                continue
            if op == "eq":
                body = {"NumericEqualityFilter": {"FilterId": fid, "Column": ref, "Value": num,
                                                   "MatchOperator": "EQUALS", "NullOption": "NON_NULLS_ONLY"}}
            else:
                bound = {"StaticValue": num}
                rng: Dict[str, Any] = {"FilterId": fid, "Column": ref, "NullOption": "NON_NULLS_ONLY"}
                if op in ("gt", "gte"):
                    rng.update({"RangeMinimum": bound, "IncludeMinimum": op == "gte"})
                else:
                    rng.update({"RangeMaximum": bound, "IncludeMaximum": op == "lte"})
                body = {"NumericRangeFilter": rng}
        elif op in ("eq", "neq", "in", "not_in"):
            items = [v.strip() for v in val.split(",") if v.strip()] if op in ("in", "not_in") else [val]
            body = {"CategoryFilter": {"FilterId": fid, "Column": ref, "Configuration": {"FilterListConfiguration": {
                "MatchOperator": "DOES_NOT_CONTAIN" if op in ("neq", "not_in") else "CONTAINS",
                "CategoryValues": items, "NullOption": "NON_NULLS_ONLY"}}}}
        elif op == "contains":
            body = {"CategoryFilter": {"FilterId": fid, "Column": ref, "Configuration": {"CustomFilterConfiguration": {
                "MatchOperator": "CONTAINS", "CategoryValue": val, "NullOption": "NON_NULLS_ONLY"}}}}
        else:
            continue
        groups.append({
            "FilterGroupId": fid + "-grp",
            "Filters": [body],
            "ScopeConfiguration": {"SelectedSheets": {"SheetVisualScopingConfigurations": [
                {"SheetId": sheet_id, "Scope": "SELECTED_VISUALS", "VisualIds": [vid]}]}},
            "CrossDataset": "SINGLE_DATASET",
            "Status": "ENABLED",
        })
    return groups


def export_quicksight(df: pd.DataFrame, charts: List[Dict[str, Any]], title: str) -> bytes:
    name = _slug(title)
    slug = re.sub(r"[^a-z0-9-]", "-", name.lower()).strip("-") or "dashboard"
    typed, kinds = _typed_frame(df)
    specs = _specs(charts, list(map(str, df.columns)))
    fields = _QSFields(kinds, next(iter(kinds)))
    sheet_id = "sheet-1"

    visuals, elements, filter_groups = [], [], []
    for i, spec in enumerate(specs):
        vid = f"v{i + 1}"
        v = _qs_visual(fields, spec, vid)
        if not v:
            continue
        visuals.append(v)
        filter_groups += _qs_filters(spec, kinds, sheet_id, vid)
        if spec["type"] == "kpi":
            span = (9, 5)
        elif spec["span"] >= 2 or spec["type"] == "table":
            span = (36, 12)
        else:
            span = (18, 12)
        elements.append({"ElementId": vid, "ElementType": "VISUAL", "ColumnSpan": span[0], "RowSpan": span[1]})

    definition = {
        "DataSetIdentifierDeclarations": [{
            "Identifier": DS_ID,
            "DataSetArn": "arn:aws:quicksight:${AWS_REGION}:${AWS_ACCOUNT_ID}:dataset/agentbi-" + slug,
        }],
        "Sheets": [{
            "SheetId": sheet_id,
            "Name": title[:100] or "Dashboard",
            "Visuals": visuals,
            "Layouts": [{"Configuration": {"GridLayout": {"Elements": elements}}}],
        }],
        "FilterGroups": filter_groups,
    }
    owner_perms = [{
        "Principal": "${QS_PRINCIPAL_ARN}",
        "Actions": [
            "quicksight:RestoreAnalysis", "quicksight:UpdateAnalysisPermissions", "quicksight:DeleteAnalysis",
            "quicksight:DescribeAnalysisPermissions", "quicksight:QueryAnalysis", "quicksight:DescribeAnalysis",
            "quicksight:UpdateAnalysis",
        ],
    }]
    dash_perms = [{
        "Principal": "${QS_PRINCIPAL_ARN}",
        "Actions": [
            "quicksight:DescribeDashboard", "quicksight:ListDashboardVersions", "quicksight:UpdateDashboardPermissions",
            "quicksight:QueryDashboard", "quicksight:UpdateDashboard", "quicksight:DeleteDashboard",
            "quicksight:DescribeDashboardPermissions", "quicksight:UpdateDashboardPublishedVersion",
        ],
    }]
    ds_perms = [{
        "Principal": "${QS_PRINCIPAL_ARN}",
        "Actions": [
            "quicksight:DescribeDataSet", "quicksight:DescribeDataSetPermissions", "quicksight:PassDataSet",
            "quicksight:DescribeIngestion", "quicksight:ListIngestions", "quicksight:UpdateDataSet",
            "quicksight:DeleteDataSet", "quicksight:CreateIngestion", "quicksight:CancelIngestion",
            "quicksight:UpdateDataSetPermissions",
        ],
    }]
    src_perms = [{
        "Principal": "${QS_PRINCIPAL_ARN}",
        "Actions": [
            "quicksight:DescribeDataSource", "quicksight:DescribeDataSourcePermissions", "quicksight:PassDataSource",
            "quicksight:UpdateDataSource", "quicksight:DeleteDataSource", "quicksight:UpdateDataSourcePermissions",
        ],
    }]

    cols = list(kinds.keys())
    casts = [{"CastColumnTypeOperation": {"ColumnName": c, "NewColumnType": _QS_TYPES[k],
                                          **({"Format": "yyyy-MM-dd'T'HH:mm:ss"} if k == "datetime" else {})}}
             for c, k in kinds.items() if _QS_TYPES[k] != "STRING"]
    data_source = {
        "AwsAccountId": "${AWS_ACCOUNT_ID}",
        "DataSourceId": f"agentbi-{slug}-src",
        "Name": f"{title[:80]} (Agent BI)",
        "Type": "S3",
        "DataSourceParameters": {"S3Parameters": {"ManifestFileLocation": {
            "Bucket": "${S3_BUCKET}", "Key": f"${{S3_PREFIX}}/{slug}/manifest.json"}}},
        "Permissions": src_perms,
    }
    data_set = {
        "AwsAccountId": "${AWS_ACCOUNT_ID}",
        "DataSetId": f"agentbi-{slug}",
        "Name": f"{title[:80]} (Agent BI)",
        "ImportMode": "SPICE",
        "PhysicalTableMap": {"data": {"S3Source": {
            "DataSourceArn": f"arn:aws:quicksight:${{AWS_REGION}}:${{AWS_ACCOUNT_ID}}:datasource/agentbi-{slug}-src",
            "UploadSettings": {"Format": "CSV", "StartFromRow": 1, "ContainsHeader": True, "TextQualifier": "DOUBLE_QUOTE", "Delimiter": ","},
            "InputColumns": [{"Name": c, "Type": "STRING"} for c in cols],
        }}},
        "LogicalTableMap": {"data": {"Alias": "data", "Source": {"PhysicalTableId": "data"},
                                     **({"DataTransforms": casts} if casts else {})}},
        "Permissions": ds_perms,
    }
    analysis = {
        "AwsAccountId": "${AWS_ACCOUNT_ID}",
        "AnalysisId": f"agentbi-{slug}-analysis",
        "Name": title[:120] or "Dashboard",
        "Definition": definition,
        "Permissions": owner_perms,
    }
    dashboard = {
        "AwsAccountId": "${AWS_ACCOUNT_ID}",
        "DashboardId": f"agentbi-{slug}",
        "Name": title[:120] or "Dashboard",
        "Definition": definition,
        "Permissions": dash_perms,
        "DashboardPublishOptions": {"AdHocFilteringOption": {"AvailabilityStatus": "ENABLED"},
                                    "ExportToCSVOption": {"AvailabilityStatus": "ENABLED"}},
    }
    manifest = {
        "fileLocations": [{"URIs": [f"s3://${{S3_BUCKET}}/${{S3_PREFIX}}/{slug}/data.csv"]}],
        "globalUploadSettings": {"format": "CSV", "delimiter": ",", "textqualifier": "\"", "containsHeader": "true"},
    }
    deploy = f"""#!/usr/bin/env bash
# Deploys "{title}" to Amazon QuickSight.
# Prerequisites: AWS CLI v2, QuickSight Enterprise edition, QuickSight allowed to read the S3 bucket.
set -euo pipefail

: "${{AWS_ACCOUNT_ID:?set AWS_ACCOUNT_ID}}"
: "${{AWS_REGION:?set AWS_REGION}}"
: "${{S3_BUCKET:?set S3_BUCKET (a bucket QuickSight can read)}}"
: "${{QS_PRINCIPAL_ARN:?set QS_PRINCIPAL_ARN, e.g. arn:aws:quicksight:us-east-1:123456789012:user/default/alice}}"
export S3_PREFIX="${{S3_PREFIX:-agent-bi}}"
export AWS_ACCOUNT_ID AWS_REGION S3_BUCKET QS_PRINCIPAL_ARN

cd "$(dirname "$0")"
mkdir -p .rendered
for f in manifest.json data-source.json dataset.json analysis.json dashboard.json; do
  envsubst '${{AWS_ACCOUNT_ID}} ${{AWS_REGION}} ${{S3_BUCKET}} ${{S3_PREFIX}} ${{QS_PRINCIPAL_ARN}}' < "$f" > ".rendered/$f"
done

aws s3 cp data.csv "s3://$S3_BUCKET/$S3_PREFIX/{slug}/data.csv"
aws s3 cp .rendered/manifest.json "s3://$S3_BUCKET/$S3_PREFIX/{slug}/manifest.json"

aws quicksight create-data-source --region "$AWS_REGION" --cli-input-json file://.rendered/data-source.json || \\
  echo "Data source exists, continuing"
sleep 5
aws quicksight create-data-set --region "$AWS_REGION" --cli-input-json file://.rendered/dataset.json || \\
  echo "Data set exists, continuing"
aws quicksight create-analysis --region "$AWS_REGION" --cli-input-json file://.rendered/analysis.json || \\
  aws quicksight update-analysis --region "$AWS_REGION" --cli-input-json "$(jq 'del(.Permissions)' .rendered/analysis.json)"
aws quicksight create-dashboard --region "$AWS_REGION" --cli-input-json file://.rendered/dashboard.json || \\
  aws quicksight update-dashboard --region "$AWS_REGION" --cli-input-json "$(jq 'del(.Permissions, .DashboardPublishOptions)' .rendered/dashboard.json)"

echo "Done. Open QuickSight > Dashboards > {title}"
"""
    readme = f"""{title} - Amazon QuickSight bundle
============================================

This bundle recreates the Agent BI dashboard in Amazon QuickSight ({len(visuals)} visuals).

Quick deploy (AWS CLI v2, envsubst and jq required):

    export AWS_ACCOUNT_ID=123456789012
    export AWS_REGION=eu-west-1
    export S3_BUCKET=my-quicksight-bucket
    export QS_PRINCIPAL_ARN=arn:aws:quicksight:eu-west-1:123456789012:user/default/me
    ./deploy.sh

What it does
1. Uploads data.csv and a manifest to s3://$S3_BUCKET/$S3_PREFIX/{slug}/
2. create-data-source (S3) -> create-data-set (SPICE, typed columns)
3. create-analysis and create-dashboard from the same Definition (analysis.json / dashboard.json)

Using another data source (Redshift, Athena, RDS...)? Create your dataset in QuickSight with the same
column names, then replace the DataSetArn in analysis.json/dashboard.json and run only steps 3.

Embedding in your website: use QuickSight's GenerateEmbedUrlForAnonymousUser or
GenerateEmbedUrlForRegisteredUser with DashboardId agentbi-{slug}.
"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("data.csv", _csv_bytes(typed))
        z.writestr("manifest.json", json.dumps(manifest, indent=2))
        z.writestr("data-source.json", json.dumps(data_source, indent=2))
        z.writestr("dataset.json", json.dumps(data_set, indent=2))
        z.writestr("analysis.json", json.dumps(analysis, indent=2))
        z.writestr("dashboard.json", json.dumps(dashboard, indent=2))
        info = zipfile.ZipInfo("deploy.sh")
        info.external_attr = 0o755 << 16
        z.writestr(info, deploy)
        z.writestr("README.txt", readme)
    return buf.getvalue()
