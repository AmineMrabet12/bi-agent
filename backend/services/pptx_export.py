"""PowerPoint export with native (editable) charts.

KPIs become number cards, bar/line/area/pie/donut/scatter become real PowerPoint
charts, heatmaps and tables become tables. Each chart slide carries its insight.
"""
from __future__ import annotations

import io
from datetime import datetime
from typing import Any, Dict, List, Optional

from pptx import Presentation
from pptx.chart.data import CategoryChartData, XyChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.enum.text import PP_ALIGN
from pptx.util import Emu, Inches, Pt

from services.reports import fmt

W, H = Inches(13.333), Inches(7.5)
INK, MUTED, LINE = RGBColor(0x18, 0x18, 0x1B), RGBColor(0x71, 0x71, 0x7A), RGBColor(0xE4, 0xE4, 0xE7)
# Categorical palette in fixed order (validated set used by the web charts).
SERIES = ["4F46E5", "0EA5E9", "F59E0B", "10B981", "EF4444", "8B5CF6", "EC4899", "64748B"]

_TYPES = {
    "bar": XL_CHART_TYPE.COLUMN_CLUSTERED, "horizontal_bar": XL_CHART_TYPE.BAR_CLUSTERED,
    "stacked_bar": XL_CHART_TYPE.COLUMN_STACKED, "line": XL_CHART_TYPE.LINE_MARKERS, "area": XL_CHART_TYPE.AREA,
    "donut": XL_CHART_TYPE.DOUGHNUT, "pie": XL_CHART_TYPE.PIE, "histogram": XL_CHART_TYPE.COLUMN_CLUSTERED,
    "funnel": XL_CHART_TYPE.BAR_CLUSTERED,
}


def _rgb(hex_color: str) -> RGBColor:
    h = (hex_color or "#4F46E5").lstrip("#")
    try:
        return RGBColor.from_string(h.upper()[:6])
    except ValueError:
        return RGBColor.from_string("4F46E5")


def _text(slide, x, y, w, h, text, size=14, bold=False, color=INK, align=PP_ALIGN.LEFT):
    box = slide.shapes.add_textbox(x, y, w, h)
    tf = box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = str(text)
    run.font.size, run.font.bold, run.font.color.rgb = Pt(size), bold, color
    run.font.name = "Calibri"
    return box


def _header(slide, title: str, subtitle: str, accent: RGBColor):
    bar = slide.shapes.add_shape(1, 0, 0, W, Inches(0.08))
    bar.fill.solid()
    bar.fill.fore_color.rgb = accent
    bar.line.fill.background()
    _text(slide, Inches(0.6), Inches(0.35), Inches(12), Inches(0.6), title, 26, True)
    if subtitle:
        _text(slide, Inches(0.6), Inches(0.95), Inches(12), Inches(0.4), subtitle, 13, color=MUTED)


def _kpi_slide(prs, kpis: List[Dict[str, Any]], accent: RGBColor, title: str):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _header(slide, title, "Headline numbers", accent)
    n = len(kpis)
    gap, top = Inches(0.3), Inches(2.0)
    width = Emu(int((W - Inches(1.2) - gap * (n - 1)) / n))
    for i, k in enumerate(kpis):
        x = Inches(0.6) + (width + gap) * i
        card = slide.shapes.add_shape(5, x, top, width, Inches(2.2))  # rounded rectangle
        card.fill.solid()
        card.fill.fore_color.rgb = RGBColor(0xFA, 0xFA, 0xFA)
        card.line.color.rgb = LINE
        d = k.get("data") or {}
        _text(slide, x + Inches(0.25), top + Inches(0.2), width - Inches(0.5), Inches(0.5), k.get("title", ""), 14, color=MUTED)
        _text(slide, x + Inches(0.25), top + Inches(0.7), width - Inches(0.5), Inches(0.9), fmt(d.get("value"), k), 34, True)
        delta = d.get("delta_pct")
        if delta is not None:
            color = RGBColor(0x15, 0x80, 0x3D) if delta >= 0 else RGBColor(0xB9, 0x1C, 0x1C)
            _text(slide, x + Inches(0.25), top + Inches(1.55), width - Inches(0.5), Inches(0.4),
                  f"{'▲' if delta >= 0 else '▼'} {abs(delta):.1f}% vs previous {d.get('period') or 'period'}", 12, color=color)


def _style_chart(chart, ctype: str, n_series: int):
    chart.font.size = Pt(11)
    chart.font.color.rgb = INK
    chart.has_legend = n_series > 1 or ctype in ("donut", "pie")
    if chart.has_legend:
        chart.legend.position = XL_LEGEND_POSITION.BOTTOM
        chart.legend.include_in_layout = False
    plot = chart.plots[0]
    if ctype in ("donut", "pie"):
        for i, point in enumerate(plot.series[0].points):
            point.format.fill.solid()
            point.format.fill.fore_color.rgb = _rgb(SERIES[i % len(SERIES)])
        plot.has_data_labels = True
        plot.data_labels.number_format = "0%"
        plot.data_labels.show_percentage = True
        plot.data_labels.show_value = False
        return
    for i, s in enumerate(plot.series):
        color = _rgb(SERIES[i % len(SERIES)])
        if ctype in ("line",):
            s.format.line.color.rgb = color
            s.format.line.width = Pt(2.25)
            s.smooth = False
        else:
            s.format.fill.solid()
            s.format.fill.fore_color.rgb = color
    if hasattr(plot, "gap_width"):
        plot.gap_width = 60
    try:
        chart.value_axis.has_major_gridlines = True
        chart.value_axis.major_gridlines.format.line.color.rgb = LINE
        chart.value_axis.format.line.fill.background()
        chart.category_axis.format.line.color.rgb = LINE
    except (AttributeError, ValueError):
        pass


def _table(slide, rows: List[List[Any]], x, y, w, h):
    rows = rows[:16]
    cols = max(len(r) for r in rows)
    shape = slide.shapes.add_table(len(rows), cols, x, y, w, Emu(min(int(h), int(Inches(0.35)) * len(rows))))
    for r, row in enumerate(rows):
        for ci in range(cols):
            cell = shape.table.cell(r, ci)
            v = row[ci] if ci < len(row) else ""
            cell.text = f"{v:,.2f}" if isinstance(v, float) else str(v)
            for run in cell.text_frame.paragraphs[0].runs:
                run.font.size = Pt(11)
                run.font.bold = r == 0


def _chart_slide(prs, ch: Dict[str, Any], accent: RGBColor):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _header(slide, ch.get("title", "Chart"), ch.get("description", ""), accent)
    d = ch.get("data") or {}
    ctype = ch.get("type", "bar")
    x, y, w, h = Inches(0.6), Inches(1.5), Inches(12.1), Inches(4.7)
    if ch.get("insight"):
        h = Inches(4.3)
        _text(slide, Inches(0.6), Inches(6.0), Inches(12.1), Inches(0.9), "Insight: " + ch["insight"], 13, color=MUTED)
    if ctype == "scatter" and d.get("points"):
        cd = XyChartData()
        s = cd.add_series(ch.get("metrics", [{}])[0].get("label") or "y")
        for p in d["points"][:2000]:
            s.add_data_point(p.get("x"), p.get("y"))
        chart = slide.shapes.add_chart(XL_CHART_TYPE.XY_SCATTER, x, y, w, h, cd).chart
        chart.has_legend = False
        return
    if ctype in ("table", "heatmap"):
        if ctype == "table":
            cols = d.get("columns") or []
            rows = [cols] + [[r.get(c, "") for c in cols] if isinstance(r, dict) else list(r) for r in (d.get("rows") or [])]
        else:
            xs, ys, vals = d.get("x_labels") or [], d.get("y_labels") or [], d.get("values") or []
            rows = [[""] + xs] + [[ys[i]] + [fmt(v, ch) for v in (vals[i] if i < len(vals) else [])] for i in range(len(ys))]
        if len(rows) > 1:
            _table(slide, rows, x, y, w, h)
        return
    labels = d.get("labels") or []
    series = d.get("series") or []
    if not labels or not series:
        _text(slide, x, y, w, Inches(1), "No data", 14, color=MUTED)
        return
    cd = CategoryChartData()
    cd.categories = [str(l) for l in labels]
    for s in series[:8]:
        cd.add_series(s["name"], [float(v or 0) for v in s["values"]])
    xl_type = _TYPES.get(ctype, XL_CHART_TYPE.COLUMN_CLUSTERED)
    if ctype in ("donut", "pie"):
        cd = CategoryChartData()
        cd.categories = [str(l) for l in labels]
        cd.add_series(series[0]["name"], [float(v or 0) for v in series[0]["values"]])
    chart = slide.shapes.add_chart(xl_type, x, y, w, h, cd).chart
    _style_chart(chart, ctype, len(series))


def build_pptx(title: str, charts: List[Dict[str, Any]], insights: List[str], brand: Dict[str, Any],
               subtitle: Optional[str] = None) -> bytes:
    accent = _rgb(brand.get("accent") or "#4F46E5")
    prs = Presentation()
    prs.slide_width, prs.slide_height = W, H
    cover = prs.slides.add_slide(prs.slide_layouts[6])
    band = cover.shapes.add_shape(1, 0, 0, Inches(0.35), H)
    band.fill.solid()
    band.fill.fore_color.rgb = accent
    band.line.fill.background()
    _text(cover, Inches(1.0), Inches(2.6), Inches(11), Inches(1.2), title, 40, True)
    _text(cover, Inches(1.0), Inches(3.7), Inches(11), Inches(0.6),
          subtitle or f"{brand.get('name') or 'Agent BI'} · {datetime.now().strftime('%d %B %Y')}", 16, color=MUTED)
    kpis = [c for c in charts if c.get("type") == "kpi"]
    for i in range(0, len(kpis), 4):
        _kpi_slide(prs, kpis[i:i + 4], accent, title)
    for ch in charts:
        if ch.get("type") != "kpi":
            _chart_slide(prs, ch, accent)
    if insights:
        slide = prs.slides.add_slide(prs.slide_layouts[6])
        _header(slide, "Key insights", "", accent)
        box = slide.shapes.add_textbox(Inches(0.6), Inches(1.4), Inches(12.1), Inches(5.6))
        tf = box.text_frame
        tf.word_wrap = True
        for i, text in enumerate(insights[:10]):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            run = p.add_run()
            run.text = f"•  {text}"
            run.font.size = Pt(16)
            run.font.color.rgb = INK
            p.space_after = Pt(10)
    out = io.BytesIO()
    prs.save(out)
    return out.getvalue()
