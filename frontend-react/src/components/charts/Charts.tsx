import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { animate, motion, useInView } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { BAD, GOOD, ValueFormat, formatValue, niceTicks, seriesColor, truncate } from './format';

/* ------------------------------------------------------------------------ */
/* Types                                                                     */
/* ------------------------------------------------------------------------ */
export interface ChartSpec {
  id: string;
  title: string;
  description?: string;
  insight?: string;
  type: string;
  source?: string;
  x?: string;
  series_by?: string;
  metrics?: { column: string; agg: string; label: string }[];
  value_format?: ValueFormat;
  currency?: string;
  highlight?: 'none' | 'max' | 'min' | 'last';
  span?: number;
  data?: any;
}

interface Series {
  name: string;
  values: (number | null)[];
}

const EASE = [0.2, 0.8, 0.2, 1] as const;

/* ------------------------------------------------------------------------ */
/* Hooks & primitives                                                        */
/* ------------------------------------------------------------------------ */
function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((s) => (Math.abs(s.width - width) > 1 || Math.abs(s.height - height) > 1 ? { width, height } : s));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

interface TipState {
  x: number;
  y: number;
  title: string;
  rows: { color?: string; label: string; value: string }[];
}

const Tooltip: React.FC<{ tip: TipState | null; width: number }> = ({ tip, width }) => {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x + 14, 4), Math.max(width - 200, 4));
  return (
    <div
      className="pointer-events-none absolute z-20 min-w-[140px] max-w-[240px] rounded-lg border border-zinc-200 bg-white/95 px-3 py-2 text-xs shadow-lg backdrop-blur animate-fade-in"
      style={{ left, top: Math.max(tip.y - 12, 0) }}
    >
      <div className="mb-1 font-medium text-ink">{tip.title}</div>
      {tip.rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-3 py-0.5">
          <span className="flex min-w-0 items-center gap-1.5 text-ink-muted">
            {r.color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: r.color }} />}
            <span className="truncate">{r.label}</span>
          </span>
          <span className="font-medium tabular-nums text-ink">{r.value}</span>
        </div>
      ))}
    </div>
  );
};

const Legend: React.FC<{ series: Series[] }> = ({ series }) =>
  series.length < 2 ? null : (
    <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
      {series.map((s, i) => (
        <span key={s.name} className="flex items-center gap-1.5 text-xs text-ink-muted">
          <span className="h-2 w-2 rounded-full" style={{ background: seriesColor(i) }} />
          {truncate(s.name, 24)}
        </span>
      ))}
    </div>
  );

/** Bar with a 4px rounded data-end and a square baseline. */
function barPath(x: number, y: number, w: number, h: number, horizontal: boolean, r = 4): string {
  if (w <= 0 || h <= 0) return '';
  if (horizontal) {
    const rr = Math.min(r, h / 2, w);
    return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`;
  }
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

const Empty: React.FC<{ label?: string }> = ({ label = 'No data to display' }) => (
  <div className="flex h-full items-center justify-center text-sm text-ink-faint">{label}</div>
);

/* ------------------------------------------------------------------------ */
/* Cartesian bar chart (vertical, grouped or stacked; histogram)             */
/* ------------------------------------------------------------------------ */
const ColumnChart: React.FC<{ chart: ChartSpec; stacked?: boolean; flush?: boolean }> = ({ chart, stacked, flush }) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const labels: string[] = chart.data?.labels || [];
  const series: Series[] = chart.data?.series || [];
  const fmt = (v: any, c = false) => formatValue(v, chart.value_format, chart.currency, c);
  const legendH = series.length > 1 ? 24 : 0;

  const m = { top: 8, right: 8, bottom: 26, left: 44 };
  const W = Math.max(width - m.left - m.right, 10);
  const H = Math.max(height - legendH - m.top - m.bottom, 10);

  const totals = labels.map((_, i) =>
    stacked ? series.reduce((a, s) => a + Math.max(0, s.values[i] || 0), 0) : Math.max(...series.map((s) => s.values[i] || 0)),
  );
  const minV = stacked ? 0 : Math.min(0, ...series.flatMap((s) => s.values.map((v) => v || 0)));
  const ticks = niceTicks(minV, Math.max(...totals, 0));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const y = (v: number) => m.top + H - ((v - yMin) / (yMax - yMin || 1)) * H;
  const band = W / Math.max(labels.length, 1);
  const groupW = flush ? band - 2 : Math.min(band * 0.7, stacked ? 40 : 24 * series.length + 4 * (series.length - 1));
  const barW = stacked || flush ? groupW : Math.max((groupW - 2 * (series.length - 1)) / series.length, 2);
  const every = Math.max(1, Math.ceil((labels.length * 64) / W));
  const maxIdx = totals.indexOf(Math.max(...totals));

  if (!labels.length) return <Empty />;
  return (
    <div className="flex h-full flex-col">
      <Legend series={series} />
      <div ref={ref} className="relative min-h-0 flex-1" onMouseLeave={() => { setTip(null); setHover(null); }}>
        {width > 0 && (
          <svg width={width} height={height - legendH} className="overflow-visible">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.left} x2={m.left + W} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#d4d4d8' : '#f4f4f5'} />
                <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-zinc-400 text-[10.5px] tabular-nums">
                  {fmt(t, true)}
                </text>
              </g>
            ))}
            {labels.map((label, i) => {
              const gx = m.left + band * i + (band - groupW) / 2;
              let acc = 0;
              return (
                <g
                  key={label + i}
                  onMouseMove={(e) => {
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setHover(i);
                    setTip({
                      x: e.clientX - r.left,
                      y: e.clientY - r.top,
                      title: label,
                      rows: series.map((s, si) => ({ color: seriesColor(si), label: s.name, value: fmt(s.values[i]) })),
                    });
                  }}
                >
                  <rect x={m.left + band * i} y={m.top} width={band} height={H} fill="transparent" />
                  {series.map((s, si) => {
                    const v = s.values[i] || 0;
                    let x0: number, top: number, h: number;
                    if (stacked) {
                      top = y(acc + Math.max(v, 0));
                      h = y(acc) - top - (si > 0 ? 2 : 0);
                      acc += Math.max(v, 0);
                      x0 = gx;
                    } else {
                      x0 = gx + si * (barW + 2);
                      top = v >= 0 ? y(v) : y(0);
                      h = Math.abs(y(v) - y(0));
                    }
                    const isTopSeg = !stacked || si === series.length - 1;
                    const dim = hover !== null && hover !== i;
                    const emphasise =
                      (chart.highlight === 'max' && series.length === 1 && i !== maxIdx) ||
                      (!!chart.data?.partial_last && i === labels.length - 1);
                    return (
                      <motion.path
                        key={s.name}
                        d={isTopSeg ? barPath(x0, top, barW, h, false) : `M${x0},${top}h${barW}v${h}h${-barW}Z`}
                        fill={seriesColor(si)}
                        initial={{ scaleY: 0, opacity: 0 }}
                        animate={{ scaleY: 1, opacity: dim ? 0.45 : emphasise ? 0.55 : 1 }}
                        transition={{ duration: 0.7, ease: EASE, delay: Math.min(i * 0.025, 0.5) }}
                        style={{ originY: 1, transformBox: 'fill-box' }}
                      />
                    );
                  })}
                  {i % every === 0 && (
                    <text x={m.left + band * i + band / 2} y={m.top + H + 16} textAnchor="middle" className="fill-zinc-500 text-[10.5px]">
                      {truncate(label, Math.max(4, Math.floor((band * every) / 6.5)))}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        <Tooltip tip={tip} width={width} />
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Horizontal bars (rankings) and funnel                                     */
/* ------------------------------------------------------------------------ */
const BarList: React.FC<{ chart: ChartSpec; funnel?: boolean }> = ({ chart, funnel }) => {
  const labels: string[] = chart.data?.labels || [];
  const s: Series = chart.data?.series?.[0] || { name: '', values: [] };
  const max = Math.max(...s.values.map((v) => Math.abs(v || 0)), 0) || 1;
  const first = s.values[0] || 0;
  const fmt = (v: any) => formatValue(v, chart.value_format, chart.currency);
  const maxIdx = s.values.indexOf(Math.max(...s.values.map((v) => v || 0)));
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  if (!labels.length) return <Empty />;
  return (
    <div ref={ref} className="flex h-full flex-col justify-center gap-[7px] overflow-y-auto pr-1">
      {labels.map((label, i) => {
        const v = s.values[i] || 0;
        const pct = (Math.abs(v) / max) * 100;
        const muted = chart.highlight === 'max' && i !== maxIdx;
        return (
          <div key={label + i} className="group grid grid-cols-[minmax(72px,30%)_1fr_auto] items-center gap-3" title={`${label}: ${fmt(v)}`}>
            <span className="truncate text-right text-xs text-ink-muted group-hover:text-ink">{label}</span>
            <div className={`relative h-[18px] ${funnel ? 'flex justify-center' : ''}`}>
              <motion.div
                className="h-full rounded-[4px]"
                style={{
                  background: seriesColor(0),
                  opacity: muted ? 0.5 : funnel ? 1 - (i / labels.length) * 0.45 : 1,
                  borderTopLeftRadius: funnel ? 4 : 0,
                  borderBottomLeftRadius: funnel ? 4 : 0,
                }}
                initial={{ width: 0 }}
                animate={{ width: inView ? `${Math.max(pct, 0.8)}%` : 0 }}
                transition={{ duration: 0.8, ease: EASE, delay: i * 0.04 }}
              />
            </div>
            <span className="min-w-[52px] text-right text-xs font-medium tabular-nums text-ink">
              {fmt(v)}
              {funnel && i > 0 && first ? (
                <span className="ml-1.5 font-normal text-ink-faint">{Math.round((v / first) * 100)}%</span>
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Line / area                                                               */
/* ------------------------------------------------------------------------ */
/** Monotone cubic interpolation (Fritsch–Carlson): smooth, never overshoots the data. */
function smoothPath(points: [number, number][]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n < 3) return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1][0] - points[i][0] || 1e-6);
    slope.push((points[i + 1][1] - points[i][1]) / dx[i]);
  }
  const t: number[] = [slope[0]];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) t.push(0);
    else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      t.push((w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]));
    }
  }
  t.push(slope[n - 2]);
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const h = dx[i] / 3;
    d += ` C${x0 + h},${y0 + t[i] * h} ${x1 - h},${y1 - t[i + 1] * h} ${x1},${y1}`;
  }
  return d;
}

const LineChart: React.FC<{ chart: ChartSpec; area?: boolean }> = ({ chart, area }) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [idx, setIdx] = useState<number | null>(null);
  const histLabels: string[] = chart.data?.labels || [];
  const series: Series[] = chart.data?.series || [];
  // Optional projection: dashed line from the last complete period plus a shaded 95% range.
  const fc = chart.data?.forecast as
    | { labels: string[]; from_index: number; series: { name: string; values: number[]; lower: number[]; upper: number[] }[] }
    | undefined;
  const labels: string[] = fc ? [...histLabels, ...fc.labels] : histLabels;
  const fmt = (v: any, c = false) => formatValue(v, chart.value_format, chart.currency, c);
  const legendH = series.length > 1 ? 24 : 0;
  const m = { top: 10, right: 12, bottom: 26, left: 44 };
  const W = Math.max(width - m.left - m.right, 10);
  const H = Math.max(height - legendH - m.top - m.bottom, 10);
  const all = [
    ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)),
    ...(fc?.series.flatMap((s) => [...s.lower, ...s.upper]) || []),
  ];
  const ticks = niceTicks(Math.min(0, ...all), Math.max(...all, 0));
  const yMin = ticks[0];
  const yMax = ticks[ticks.length - 1];
  const x = (i: number) => m.left + (labels.length <= 1 ? W / 2 : (i / (labels.length - 1)) * W);
  // Forecast x positions: index 0 is the anchor (last complete period), then each projected period.
  const fx = (k: number) => x(histLabels.length + k);
  const y = (v: number) => m.top + H - ((v - yMin) / (yMax - yMin || 1)) * H;
  const every = Math.max(1, Math.ceil((labels.length * 60) / W));
  const gid = useMemo(() => `g${Math.random().toString(36).slice(2, 8)}`, []);

  if (!labels.length) return <Empty />;
  return (
    <div className="flex h-full flex-col">
      <Legend series={series} />
      <div ref={ref} className="relative min-h-0 flex-1" onMouseLeave={() => setIdx(null)}>
        {width > 0 && (
          <svg
            width={width}
            height={height - legendH}
            className="overflow-visible"
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const px = e.clientX - r.left - m.left;
              const i = Math.round((px / W) * (labels.length - 1));
              setIdx(Math.max(0, Math.min(labels.length - 1, i)));
            }}
          >
            <defs>
              {series.map((_, si) => (
                <linearGradient key={si} id={`${gid}-${si}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={seriesColor(si)} stopOpacity={series.length > 1 ? 0.16 : 0.22} />
                  <stop offset="100%" stopColor={seriesColor(si)} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={m.left} x2={m.left + W} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#d4d4d8' : '#f4f4f5'} />
                <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-zinc-400 text-[10.5px] tabular-nums">
                  {fmt(t, true)}
                </text>
              </g>
            ))}
            {labels.map((l, i) =>
              i % every === 0 || i === labels.length - 1 ? (
                <text key={l + i} x={x(i)} y={m.top + H + 16} textAnchor="middle" className="fill-zinc-500 text-[10.5px]">
                  {truncate(l, 12)}
                </text>
              ) : null,
            )}
            {fc && fc.series.map((f, si) => {
              const src = series.find((s) => s.name === f.name);
              const anchorV = src?.values[fc.from_index] ?? f.values[0];
              const anchor: [number, number] = [x(fc.from_index), y(anchorV ?? 0)];
              const upper = f.upper.map((v, k) => [fx(k), y(v)] as [number, number]);
              const lower = f.lower.map((v, k) => [fx(k), y(v)] as [number, number]).reverse();
              const band = `M${anchor[0]},${anchor[1]} ${upper.map((p) => `L${p[0]},${p[1]}`).join(' ')} ${lower.map((p) => `L${p[0]},${p[1]}`).join(' ')} Z`;
              const line = [anchor, ...f.values.map((v, k) => [fx(k), y(v)] as [number, number])];
              const color = seriesColor(series.findIndex((s) => s.name === f.name) >= 0 ? series.findIndex((s) => s.name === f.name) : si);
              return (
                <g key={`fc-${f.name}`}>
                  <motion.path d={band} fill={color} initial={{ opacity: 0 }} animate={{ opacity: 0.1 }} transition={{ delay: 1.1 }} />
                  <motion.path
                    d={`M${line.map((p) => `${p[0]},${p[1]}`).join(' L')}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    strokeLinecap="round"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 0.9 }}
                    transition={{ delay: 1.1 }}
                  >
                    <title>Forecast with 95% range</title>
                  </motion.path>
                </g>
              );
            })}
            {fc && (
              <text x={fx(0)} y={m.top + 10} textAnchor="start" className="fill-zinc-400 text-[10.5px]">
                Forecast
              </text>
            )}
            {series.map((s, si) => {
              const all = s.values.map((v, i) => [x(i), y(v ?? 0)] as [number, number]);
              const partial = !!chart.data?.partial_last && all.length > 2;
              const pts = partial ? all.slice(0, -1) : all;
              const line = smoothPath(pts);
              const lastX = pts.length ? pts[pts.length - 1][0] : x(0);
              return (
                <g key={s.name}>
                  {(area || series.length === 1) && (
                    <motion.path
                      d={`${line} L${lastX},${y(Math.max(yMin, 0))} L${x(0)},${y(Math.max(yMin, 0))} Z`}
                      fill={`url(#${gid}-${si})`}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.9, delay: 0.35 }}
                    />
                  )}
                  <motion.path
                    d={line}
                    fill="none"
                    stroke={seriesColor(si)}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 1.1, ease: EASE, delay: si * 0.12 }}
                  />
                  {partial && (
                    <motion.line
                      x1={pts[pts.length - 1][0]}
                      y1={pts[pts.length - 1][1]}
                      x2={all[all.length - 1][0]}
                      y2={all[all.length - 1][1]}
                      stroke={seriesColor(si)}
                      strokeWidth={2}
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 0.7 }}
                      transition={{ delay: 1.1 }}
                    >
                      <title>Partial period: data does not cover the whole period yet</title>
                    </motion.line>
                  )}
                  {series.length <= 3 && pts.length > 0 && !partial && (
                    <motion.circle
                      cx={pts[pts.length - 1][0]}
                      cy={pts[pts.length - 1][1]}
                      r={4}
                      fill={seriesColor(si)}
                      stroke="#fff"
                      strokeWidth={2}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: 1.1 + si * 0.12 }}
                    />
                  )}
                </g>
              );
            })}
            {idx !== null && (
              <g pointerEvents="none">
                <line x1={x(idx)} x2={x(idx)} y1={m.top} y2={m.top + H} stroke="#a1a1aa" strokeDasharray="3 3" />
                {idx < histLabels.length
                  ? series.map((s, si) => (
                      <circle key={s.name} cx={x(idx)} cy={y(s.values[idx] ?? 0)} r={4.5} fill={seriesColor(si)} stroke="#fff" strokeWidth={2} />
                    ))
                  : fc?.series.map((f, si) => (
                      <circle key={f.name} cx={x(idx)} cy={y(f.values[idx - histLabels.length] ?? 0)} r={4.5} fill="#fff" stroke={seriesColor(si)} strokeWidth={2} />
                    ))}
              </g>
            )}
          </svg>
        )}
        <Tooltip
          width={width}
          tip={
            idx === null
              ? null
              : {
                  x: x(idx),
                  y: 0,
                  title:
                    idx >= histLabels.length
                      ? `${labels[idx]} (forecast)`
                      : chart.data?.partial_last && idx === histLabels.length - 1 ? `${labels[idx]} (partial)` : labels[idx],
                  rows:
                    idx >= histLabels.length && fc
                      ? fc.series.map((f, si) => {
                          const k = idx - histLabels.length;
                          return { color: seriesColor(si), label: f.name, value: `${fmt(f.values[k])} (${fmt(f.lower[k], true)}–${fmt(f.upper[k], true)})` };
                        })
                      : series.map((s, si) => ({ color: seriesColor(si), label: s.name, value: fmt(s.values[idx]) })),
                }
          }
        />
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Donut / pie                                                               */
/* ------------------------------------------------------------------------ */
const DonutChart: React.FC<{ chart: ChartSpec; pie?: boolean }> = ({ chart, pie }) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const labels: string[] = chart.data?.labels || [];
  const values = (chart.data?.series?.[0]?.values || []).map((v: number | null) => Math.max(v || 0, 0));
  const total = values.reduce((a: number, b: number) => a + b, 0);
  const fmt = (v: any) => formatValue(v, chart.value_format, chart.currency);
  const side = Math.max(Math.min(height, width * 0.5), 60);
  const R = side / 2 - 4;
  const thickness = pie ? R : Math.max(R * 0.28, 12);
  const r = R - thickness / 2;
  const C = 2 * Math.PI * r;
  const gap = values.length > 1 ? 2 : 0;
  let acc = 0;

  if (!labels.length || !total) return <Empty />;
  return (
    <div ref={ref} className="flex h-full items-center gap-5">
      {width > 0 && (
        <svg width={side} height={side} className="shrink-0 -rotate-90">
          {values.map((v: number, i: number) => {
            const len = (v / total) * C;
            const start = acc;
            acc += len;
            const dim = hover !== null && hover !== i;
            return (
              <motion.circle
                key={labels[i] + i}
                cx={side / 2}
                cy={side / 2}
                r={r}
                fill="none"
                stroke={seriesColor(i)}
                strokeWidth={hover === i ? thickness + 4 : thickness}
                strokeDashoffset={-start}
                initial={{ strokeDasharray: `0 ${C}` }}
                animate={{ strokeDasharray: `${Math.max(len - gap, 0.5)} ${C}`, opacity: dim ? 0.4 : 1 }}
                transition={{ duration: 0.9, ease: EASE, delay: i * 0.07 }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                style={{ cursor: 'pointer' }}
              />
            );
          })}
          {!pie && (
            <g className="rotate-90" style={{ transformOrigin: `${side / 2}px ${side / 2}px` }}>
              <text x={side / 2} y={side / 2 - 6} textAnchor="middle" className="fill-zinc-400 text-[10.5px]">
                {hover !== null ? truncate(labels[hover], 16) : 'Total'}
              </text>
              <text x={side / 2} y={side / 2 + 12} textAnchor="middle" className="fill-zinc-900 text-[15px] font-semibold tabular-nums">
                {hover !== null ? fmt(values[hover]) : formatValue(total, chart.value_format, chart.currency, true)}
              </text>
            </g>
          )}
        </svg>
      )}
      <div className="min-w-0 flex-1 space-y-1.5 overflow-y-auto">
        {labels.map((l, i) => (
          <div
            key={l + i}
            className={`flex items-center gap-2 rounded-md px-1.5 py-0.5 text-xs transition-colors ${hover === i ? 'bg-zinc-50' : ''}`}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: seriesColor(i) }} />
            <span className="min-w-0 flex-1 truncate text-ink-muted">{l}</span>
            <span className="tabular-nums font-medium text-ink">{Math.round((values[i] / total) * 1000) / 10}%</span>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Scatter                                                                   */
/* ------------------------------------------------------------------------ */
const ScatterChart: React.FC<{ chart: ChartSpec }> = ({ chart }) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<TipState | null>(null);
  const points: { x: number; y: number; g?: string }[] = chart.data?.points || [];
  const groups = useMemo(() => Array.from(new Set(points.map((p) => p.g || ''))).slice(0, 8), [points]);
  const m = { top: 8, right: 12, bottom: 34, left: 48 };
  const legendH = groups.length > 1 ? 24 : 0;
  const W = Math.max(width - m.left - m.right, 10);
  const H = Math.max(height - legendH - m.top - m.bottom, 10);
  const xt = niceTicks(Math.min(...points.map((p) => p.x)), Math.max(...points.map((p) => p.x)));
  const yt = niceTicks(Math.min(...points.map((p) => p.y)), Math.max(...points.map((p) => p.y)));
  const sx = (v: number) => m.left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * W;
  const sy = (v: number) => m.top + H - ((v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1)) * H;
  const fmt = (v: any) => formatValue(v, 'number', '', true);
  if (!points.length) return <Empty />;
  return (
    <div className="flex h-full flex-col">
      <Legend series={groups.length > 1 ? groups.map((g) => ({ name: g, values: [] })) : []} />
      <div ref={ref} className="relative min-h-0 flex-1" onMouseLeave={() => setTip(null)}>
        {width > 0 && (
          <svg width={width} height={height - legendH} className="overflow-visible">
            {yt.map((t) => (
              <g key={`y${t}`}>
                <line x1={m.left} x2={m.left + W} y1={sy(t)} y2={sy(t)} stroke="#f4f4f5" />
                <text x={m.left - 8} y={sy(t)} dy="0.32em" textAnchor="end" className="fill-zinc-400 text-[10.5px]">{fmt(t)}</text>
              </g>
            ))}
            {xt.map((t) => (
              <text key={`x${t}`} x={sx(t)} y={m.top + H + 16} textAnchor="middle" className="fill-zinc-400 text-[10.5px]">{fmt(t)}</text>
            ))}
            <text x={m.left + W / 2} y={m.top + H + 31} textAnchor="middle" className="fill-zinc-500 text-[10.5px]">
              {chart.data?.x_label}
            </text>
            {points.map((p, i) => {
              const gi = Math.max(groups.indexOf(p.g || ''), 0);
              return (
                <motion.circle
                  key={i}
                  cx={sx(p.x)}
                  cy={sy(p.y)}
                  r={4}
                  fill={seriesColor(gi)}
                  fillOpacity={0.75}
                  stroke="#fff"
                  strokeWidth={1.5}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ duration: 0.35, delay: Math.min(i * 0.002, 0.8) }}
                  onMouseEnter={(e) => {
                    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                    setTip({
                      x: e.clientX - r.left,
                      y: e.clientY - r.top,
                      title: p.g || 'Point',
                      rows: [
                        { label: chart.data?.x_label || 'x', value: fmt(p.x) },
                        { label: chart.data?.y_label || 'y', value: fmt(p.y) },
                      ],
                    });
                  }}
                />
              );
            })}
          </svg>
        )}
        <Tooltip tip={tip} width={width} />
        {typeof chart.data?.correlation === 'number' && (
          <span className="absolute right-2 top-0 badge">r = {chart.data.correlation.toFixed(2)}</span>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Heatmap (sequential: one hue, light -> dark)                              */
/* ------------------------------------------------------------------------ */
const Heatmap: React.FC<{ chart: ChartSpec }> = ({ chart }) => {
  const xl: string[] = chart.data?.x_labels || [];
  const yl: string[] = chart.data?.y_labels || [];
  const vals: (number | null)[][] = chart.data?.values || [];
  const flat = vals.flat().filter((v): v is number => v !== null);
  const min = Math.min(...flat);
  const max = Math.max(...flat);
  const fmt = (v: any) => formatValue(v, chart.value_format, chart.currency, true);
  if (!xl.length || !yl.length) return <Empty />;
  return (
    <div className="h-full overflow-auto">
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: `minmax(64px,auto) repeat(${xl.length}, minmax(36px,1fr))` }}>
        <div />
        {xl.map((l) => (
          <div key={l} className="truncate px-1 pb-1 text-center text-[10.5px] text-ink-muted" title={l}>{l}</div>
        ))}
        {yl.map((row, ri) => (
          <React.Fragment key={row}>
            <div className="truncate pr-2 text-right text-[11px] leading-8 text-ink-muted" title={row}>{row}</div>
            {xl.map((col, ci) => {
              const v = vals[ri]?.[ci] ?? 0;
              const t = max === min ? 0.5 : (v - min) / (max - min);
              return (
                <motion.div
                  key={col}
                  title={`${row} · ${col}: ${fmt(v)}`}
                  className="flex h-8 items-center justify-center rounded-[4px] text-[10.5px] font-medium tabular-nums"
                  style={{
                    background: `rgb(var(--accent-600) / ${0.06 + t * 0.94})`,
                    color: t > 0.55 ? '#fff' : '#3f3f46',
                  }}
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.4, delay: (ri + ci) * 0.02 }}
                >
                  {fmt(v)}
                </motion.div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Table with inline data bars                                               */
/* ------------------------------------------------------------------------ */
const DataTable: React.FC<{ chart: ChartSpec }> = ({ chart }) => {
  const cols: string[] = chart.data?.columns || [];
  const rows: any[][] = chart.data?.rows || [];
  const numericCol = cols.findIndex((_, ci) => ci > 0 && rows.every((r) => typeof r[ci] === 'number' || r[ci] === null));
  const max = numericCol > 0 ? Math.max(...rows.map((r) => Math.abs(r[numericCol] || 0))) || 1 : 1;
  if (!rows.length) return <Empty />;
  return (
    <div className="h-full overflow-auto rounded-lg border border-zinc-100">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-zinc-50/95 backdrop-blur">
          <tr>
            {cols.map((c, ci) => (
              <th key={c} className={`whitespace-nowrap px-3 py-2 font-medium text-ink-muted ${ci > 0 ? 'text-right' : 'text-left'}`}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {rows.map((r, ri) => (
            <motion.tr key={ri} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: ri * 0.02 }} className="hover:bg-zinc-50/60">
              {r.map((v, ci) => (
                <td key={ci} className={`relative whitespace-nowrap px-3 py-2 ${ci > 0 ? 'text-right tabular-nums text-ink' : 'text-ink-soft'}`}>
                  {ci === numericCol && (
                    <span className="absolute inset-y-1.5 right-0 rounded-l bg-accent-500/10" style={{ width: `${(Math.abs(v || 0) / max) * 70}%` }} />
                  )}
                  <span className="relative">{typeof v === 'number' ? formatValue(v, ci === numericCol ? chart.value_format : 'number', chart.currency) : String(v ?? '–')}</span>
                </td>
              ))}
            </motion.tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* KPI card                                                                  */
/* ------------------------------------------------------------------------ */
const CountUp: React.FC<{ value: number; render: (v: number) => string }> = ({ value, render }) => {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const controls = animate(0, value, {
      duration: 1.1,
      ease: EASE as any,
      onUpdate: (v) => {
        el.textContent = render(Number.isInteger(value) ? Math.round(v) : v);
      },
    });
    return () => controls.stop();
  }, [value, render]);
  return <span ref={ref}>{render(value)}</span>;
};

const Sparkline: React.FC<{ values: (number | null)[]; positive: boolean }> = ({ values, positive }) => {
  const [ref, { width, height }] = useSize<HTMLDivElement>();
  const nums = values.map((v) => v ?? 0);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const pts = nums.map((v, i) => [
    (i / Math.max(nums.length - 1, 1)) * (width - 4) + 2,
    height - 3 - ((v - min) / (max - min || 1)) * (height - 6),
  ]) as [number, number][];
  const d = smoothPath(pts);
  const color = positive ? 'rgb(var(--accent-600))' : '#a1a1aa';
  return (
    <div ref={ref} className="h-10 w-full">
      {width > 0 && nums.length > 1 && (
        <svg width={width} height={height}>
          <motion.path d={`${d} L${width - 2},${height} L2,${height} Z`} fill={color} fillOpacity={0.08} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} />
          <motion.path d={d} fill="none" stroke={color} strokeWidth={1.75} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: EASE }} />
        </svg>
      )}
    </div>
  );
};

export const KpiCard: React.FC<{ chart: ChartSpec; actions?: React.ReactNode; index?: number }> = ({ chart, actions, index = 0 }) => {
  const d = chart.data || {};
  const raw = Number(d.value);
  const delta: number | undefined = typeof d.delta_pct === 'number' ? d.delta_pct : undefined;
  const render = React.useCallback((v: number) => formatValue(v, chart.value_format, chart.currency, Math.abs(v) >= 1e5), [chart.value_format, chart.currency]);
  const Icon = delta === undefined ? Minus : delta >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE, delay: index * 0.06 }}
      className="card card-hover group relative flex h-full flex-col p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium text-ink-muted">{chart.title}</p>
        {actions}
      </div>
      <div className="mt-2 flex items-end gap-2">
        <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-ink">
          {Number.isFinite(raw) ? <CountUp value={raw} render={render} /> : '–'}
        </span>
        {delta !== undefined && (
          <span
            className="mb-0.5 inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
            style={{ color: delta >= 0 ? GOOD : BAD, background: delta >= 0 ? '#ecfdf3' : '#fef3f2' }}
            title={d.period ? `vs previous period (${d.period})` : undefined}
          >
            <Icon className="h-3 w-3" />
            {Math.abs(delta).toFixed(1)}%
          </span>
        )}
      </div>
      {chart.description && <p className="mt-1.5 line-clamp-1 text-xs text-ink-faint">{chart.description}</p>}
      {Array.isArray(d.spark) && d.spark.length > 1 && (
        <div className="mt-auto pt-3">
          <Sparkline values={d.spark} positive={delta === undefined || delta >= 0} />
        </div>
      )}
    </motion.div>
  );
};

/* ------------------------------------------------------------------------ */
/* Dispatcher                                                                */
/* ------------------------------------------------------------------------ */
export const isLegacyChart = (chart: any) => !!chart?.data && (Array.isArray(chart.data?.data) || Array.isArray(chart.data) || !!chart.data?.layout);

export const ChartBody: React.FC<{ chart: ChartSpec }> = ({ chart }) => {
  if (!chart?.data) return <Empty />;
  if (isLegacyChart(chart)) return <Empty label="This chart was made with an older version. Regenerate it to view." />;
  switch (chart.type) {
    case 'line':
      return <LineChart chart={chart} />;
    case 'area':
      return <LineChart chart={chart} area />;
    case 'bar':
      return (chart.data?.labels?.length || 0) > 14 && !chart.data?.temporal && (chart.data?.series?.length || 0) === 1 ? (
        <BarList chart={chart} />
      ) : (
        <ColumnChart chart={chart} />
      );
    case 'stacked_bar':
      return <ColumnChart chart={chart} stacked />;
    case 'histogram':
      return <ColumnChart chart={chart} flush />;
    case 'horizontal_bar':
      return (chart.data?.series?.length || 0) > 1 ? <ColumnChart chart={chart} /> : <BarList chart={chart} />;
    case 'funnel':
      return <BarList chart={chart} funnel />;
    case 'donut':
      return <DonutChart chart={chart} />;
    case 'pie':
      return <DonutChart chart={chart} pie />;
    case 'scatter':
      return <ScatterChart chart={chart} />;
    case 'heatmap':
      return <Heatmap chart={chart} />;
    case 'table':
      return <DataTable chart={chart} />;
    default:
      return <ColumnChart chart={chart} />;
  }
};

/** Standard chart card used by dashboard, data-quality, report and embeds. */
export const ChartCard: React.FC<{
  chart: ChartSpec;
  actions?: React.ReactNode;
  height?: number;
  index?: number;
  showInsight?: boolean;
}> = ({ chart, actions, height = 280, index = 0, showInsight = true }) => {
  if (chart.type === 'kpi') return <KpiCard chart={chart} actions={actions} index={index} />;
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.5, ease: EASE }}
      className="card card-hover group flex h-full flex-col p-5"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-ink">{chart.title}</h3>
          {chart.description && <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">{chart.description}</p>}
        </div>
        {actions}
      </div>
      <div style={{ height }} className="min-h-0">
        <ChartBody chart={chart} />
      </div>
      {showInsight && chart.insight && (
        <p className="mt-3 border-t border-zinc-100 pt-3 text-xs leading-relaxed text-ink-muted">
          <span className="mr-1 font-medium text-accent-700">Insight</span>
          {chart.insight}
        </p>
      )}
    </motion.div>
  );
};
