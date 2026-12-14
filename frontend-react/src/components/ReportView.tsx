import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Loader2, Printer, RefreshCw, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { errorMessage, generateReport } from '../services/api';
import { ChartBody, KpiCard, isLegacyChart } from './charts/Charts';
import { formatValue } from './charts/format';

const reportKey = (charts: any[]) =>
  JSON.stringify(charts.map((c: any) => [c.id, c.title, c.type]));

export const ReportView: React.FC = () => {
  const {
    dashboard, dashboards, setCurrentStep, sessionId, isMultiTable, selectedTable, tableNames,
    reports, setReportCache, updateStepStatus, setErrorPopup, language,
  } = useStore();

  const tableKey = isMultiTable ? selectedTable || tableNames[0] : undefined;
  const current = useMemo(() => {
    if (isMultiTable) return tableKey ? dashboards[tableKey] : null;
    return dashboards['default'] || Object.values(dashboards)[0] || dashboard || null;
  }, [isMultiTable, tableKey, dashboards, dashboard]);
  const storeKey = tableKey || Object.keys(dashboards)[0] || 'default';
  const report = reports?.[storeKey];
  const charts: any[] = useMemo(() => (current?.charts || []).filter((c: any) => !isLegacyChart(c)), [current]);
  const key = useMemo(() => reportKey(charts), [charts]);

  const [loading, setLoading] = useState(false);

  const fetchReport = async (manual = false) => {
    if (!charts.length) return;
    setLoading(true);
    updateStepStatus('report', 'in_progress');
    try {
      const res = await generateReport(charts, sessionId || undefined, tableKey);
      setReportCache({ ...res, key }, key, storeKey);
      updateStepStatus('report', 'completed');
      if (manual) toast.success('Report regenerated');
    } catch (err) {
      setErrorPopup(await errorMessage(err, 'Failed to generate the report'));
      updateStepStatus('report', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!charts.length) return;
    if (report?.executive_summary && (report.key === key || !report.key)) {
      updateStepStatus('report', 'completed');
      return;
    }
    fetchReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, storeKey]);

  const dateLabel = new Date().toLocaleDateString(language === 'fr' ? 'fr-FR' : 'en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  });

  if (!charts.length) {
    return (
      <div className="flex min-h-full items-center justify-center bg-surface-subtle p-8">
        <div className="card max-w-sm p-8 text-center">
          <h2 className="text-lg font-semibold text-ink">No dashboard yet</h2>
          <p className="muted mt-1">Generate a dashboard first; the report is written from its results.</p>
          <button onClick={() => setCurrentStep(5)} className="btn btn-accent mt-5">Go to dashboard</button>
        </div>
      </div>
    );
  }

  const kpis = charts.filter((c) => c.type === 'kpi');
  const sectionFor = (i: number) => (report?.sections || []).find((s: any) => s.chart_index === i);

  return (
    <div className="min-h-full bg-surface-subtle print:bg-white">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-6 pt-6 print:hidden">
        <div className="flex items-center gap-1">
          <button onClick={() => setCurrentStep(-1)} className="btn btn-ghost btn-sm -ml-2">
            <ArrowLeft className="h-4 w-4" /> Project
          </button>
          <button onClick={() => setCurrentStep(5)} className="btn btn-ghost btn-sm">Dashboard</button>
        </div>
        <div className="flex gap-2">
          <button onClick={() => fetchReport(true)} className="btn btn-secondary" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Regenerate
          </button>
          <button onClick={() => window.print()} className="btn btn-primary" disabled={loading || !report}>
            <Printer className="h-4 w-4" /> Print / PDF
          </button>
        </div>
      </div>

      <article className="mx-auto my-6 max-w-4xl rounded-2xl border border-zinc-200 bg-white px-8 py-12 shadow-sm md:px-14 print:my-0 print:border-0 print:shadow-none">
        <header className="border-b border-zinc-100 pb-8">
          <div className="eyebrow">Business intelligence report</div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink md:text-4xl">{current?.title || tableKey || 'Data overview'}</h1>
          <p className="muted mt-2">{dateLabel}</p>
        </header>

        {loading || !report ? (
          <div className="space-y-4 py-10">
            <div className="flex items-center gap-2 text-sm text-ink-muted">
              <Sparkles className="h-4 w-4 animate-pulse text-accent-600" /> Claude is writing the report…
            </div>
            {[90, 75, 82, 60].map((w, i) => <div key={i} className="skeleton h-4 rounded" style={{ width: `${w}%` }} />)}
          </div>
        ) : (
          <div className="space-y-12 pt-10">
            {kpis.length > 0 && (
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 print:grid-cols-4">
                {kpis.map((c, i) => <KpiCard key={c.id || i} chart={c} index={i} />)}
              </div>
            )}

            <section>
              <h2 className="mb-3 text-lg font-semibold text-ink">Executive summary</h2>
              <p className="text-[15px] leading-7 text-ink-soft">{report.executive_summary}</p>
            </section>

            <div className="grid gap-10 md:grid-cols-2">
              <section>
                <h2 className="mb-3 text-lg font-semibold text-ink">Key findings</h2>
                <ol className="space-y-3">
                  {(report.key_findings || []).map((f: string, i: number) => (
                    <li key={i} className="flex gap-3 text-sm leading-relaxed text-ink-soft">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold text-ink-muted">{i + 1}</span>
                      {f}
                    </li>
                  ))}
                </ol>
              </section>
              <section>
                <h2 className="mb-3 text-lg font-semibold text-ink">Recommendations</h2>
                <ul className="space-y-3">
                  {(report.recommendations || []).map((r: string, i: number) => (
                    <li key={i} className="rounded-lg border-l-2 border-accent-500 bg-accent-50/50 py-2 pl-3 pr-2 text-sm leading-relaxed text-ink-soft">
                      {r}
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <section className="space-y-10 print:break-before-page">
              <h2 className="border-b border-zinc-100 pb-3 text-lg font-semibold text-ink">Detailed analysis</h2>
              {charts.map((c, i) => {
                if (c.type === 'kpi') return null;
                const s = sectionFor(i);
                return (
                  <div key={c.id || i} className="grid gap-6 break-inside-avoid md:grid-cols-[1.25fr_1fr]">
                    <div>
                      <h3 className="text-[15px] font-semibold text-ink">{c.title}</h3>
                      {c.description && <p className="mb-3 text-xs text-ink-muted">{c.description}</p>}
                      <div className="h-[250px] rounded-xl border border-zinc-100 p-3">
                        <ChartBody chart={c} />
                      </div>
                    </div>
                    <div className="space-y-3 pt-1">
                      <p className="text-sm leading-relaxed text-ink-soft">{s?.analysis || c.insight || ''}</p>
                      {s?.insight && (
                        <p className="rounded-lg bg-zinc-50 p-3 text-sm leading-relaxed text-ink">
                          <span className="mr-1 font-semibold text-accent-700">So what:</span>{s.insight}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>

            <footer className="border-t border-zinc-100 pt-6 text-center text-xs text-ink-faint">
              Figures computed from {formatValue(charts.length, 'number')} visuals on the source data · Confidential
            </footer>
          </div>
        )}
      </article>
    </div>
  );
};
