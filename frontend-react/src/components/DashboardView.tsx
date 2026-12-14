import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, FileText, Loader2, MoreHorizontal, Pencil, Plus, RefreshCw, Share2, Sparkles, Trash2, AlertTriangle,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ChartActionModal } from './ChartActionModal';
import { ExportMenu } from './ExportMenu';
import { EmbedModal } from './EmbedModal';
import { ChartCard, isLegacyChart } from './charts/Charts';
import { setChartLocale } from './charts/format';
import { addDashboardCharts, errorMessage, generateDashboard } from '../services/api';
import { useStore } from '../store/useStore';

/* Per-chart overflow menu ------------------------------------------------- */
const ChartMenu: React.FC<{ onModify: () => void; onDelete: () => void }> = ({ onModify, onDelete }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className="btn-icon -mr-1.5 -mt-1 h-7 w-7 opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
        aria-label="Chart options"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 w-40 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg animate-rise-in">
          <button
            onClick={() => { setOpen(false); onModify(); }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-ink-soft hover:bg-zinc-50"
          >
            <Pencil className="h-3.5 w-3.5" /> Edit with AI
          </button>
          <button
            onClick={() => { setOpen(false); onDelete(); }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm text-red-600 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
        </div>
      )}
    </div>
  );
};

/* Loading skeleton -------------------------------------------------------- */
const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6">
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[132px] rounded-xl" />)}
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[360px] rounded-xl" />)}
    </div>
  </div>
);

export const DashboardView: React.FC = () => {
  const {
    sessionId, tableNames, isMultiTable, selectedTable, dashboards, dashboard: legacyDashboard,
    setDashboard, updateStepStatus, setCurrentStep, setErrorPopup, setSelectedTable, dataDictionary, language,
  } = useStore();

  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [composer, setComposer] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [embedOpen, setEmbedOpen] = useState(false);

  useEffect(() => setChartLocale(language), [language]);

  useEffect(() => {
    if (isMultiTable && tableNames.length > 0 && !selectedTable) setSelectedTable(tableNames[0]);
  }, [isMultiTable, tableNames, selectedTable, setSelectedTable]);

  const targetTable = isMultiTable ? selectedTable || undefined : undefined;

  const current = useMemo(() => {
    if (isMultiTable) return selectedTable ? dashboards[selectedTable] || null : null;
    return dashboards['default'] || Object.values(dashboards)[0] || legacyDashboard || null;
  }, [isMultiTable, selectedTable, dashboards, legacyDashboard]);

  const charts: any[] = current?.charts || [];
  const kpis = charts.map((c, i) => ({ c, i })).filter(({ c }) => c.type === 'kpi');
  const visuals = charts.map((c, i) => ({ c, i })).filter(({ c }) => c.type !== 'kpi');
  const legacy = charts.some(isLegacyChart);
  const title = current?.title || (isMultiTable && selectedTable ? selectedTable : 'Overview');

  const save = (next: any) => setDashboard(next, targetTable);

  const handleGenerate = async () => {
    if (isMultiTable && !targetTable) {
      toast.error('Select a table first.');
      return;
    }
    setLoading(true);
    setComposer(false);
    try {
      const res = await generateDashboard(sessionId!, targetTable, dataDictionary, prompt);
      save({ ...res, title: current?.title, embed_id: current?.embed_id });
      setPrompt('');
      updateStepStatus('dashboard', 'completed');
      if (res.warnings?.length) toast(`${res.warnings.length} chart(s) could not be built and were skipped.`);
      else toast.success('Dashboard ready');
    } catch (err) {
      setErrorPopup(await errorMessage(err, 'Failed to generate the dashboard'));
      updateStepStatus('dashboard', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAddMore = async () => {
    if (!sessionId || !charts.length) return;
    setLoadingMore(true);
    try {
      const res = await addDashboardCharts(sessionId, charts.map((c) => c.title || ''), targetTable, dataDictionary);
      if (res.charts?.length) {
        save({ ...current, charts: [...charts, ...res.charts] });
        toast.success(`Added ${res.charts.length} chart${res.charts.length > 1 ? 's' : ''}`);
      } else {
        toast('No new charts to add.');
      }
    } catch (err) {
      setErrorPopup(await errorMessage(err, 'Failed to add charts'));
    } finally {
      setLoadingMore(false);
    }
  };

  const removeChart = (index: number) => {
    save({ ...current, charts: charts.filter((_, i) => i !== index) });
    toast.success('Chart removed');
  };

  const replaceChart = (chart: any) => {
    if (activeIndex === null) return;
    save({ ...current, charts: charts.map((c, i) => (i === activeIndex ? chart : c)) });
    setActiveIndex(null);
  };

  const tableSelect = isMultiTable && (
    <select className="input h-9 w-auto min-w-[160px] py-0 text-sm" value={selectedTable || ''} onChange={(e) => setSelectedTable(e.target.value)}>
      {tableNames.map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  );

  /* Empty / compose state ------------------------------------------------- */
  if ((!current || composer) && !loading) {
    return (
      <div className="flex min-h-full items-center justify-center bg-surface-subtle px-6 py-16">
        <div className="w-full max-w-xl animate-rise-in">
          <button onClick={() => (composer ? setComposer(false) : setCurrentStep(-1))} className="btn btn-ghost btn-sm mb-6 -ml-2">
            <ArrowLeft className="h-4 w-4" /> {composer ? 'Back to dashboard' : (language === 'fr' ? 'Retour au projet' : 'Back to project')}
          </button>
          <div className="card p-8">
            <div className="mb-6 flex h-11 w-11 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
              <Sparkles className="h-5 w-5" />
            </div>
            <h1 className="page-title">{composer ? 'Regenerate dashboard' : 'Generate a dashboard'}</h1>
            <p className="muted mt-1.5">
              Claude studies your data, picks the KPIs and charts that matter, and computes every number from the real dataset.
            </p>
            <div className="mt-6 space-y-4">
              {isMultiTable && (
                <div>
                  <label className="label">Table</label>
                  {tableSelect}
                </div>
              )}
              <div>
                <label className="label">Focus (optional)</label>
                <textarea
                  className="textarea h-24"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. Focus on revenue trends by region and highlight under-performing products."
                  maxLength={2000}
                />
              </div>
              <button className="btn btn-accent btn-lg w-full" onClick={handleGenerate}>
                <Sparkles className="h-4 w-4" />
                {composer ? 'Regenerate' : 'Generate dashboard'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-surface-subtle">
      <div className="mx-auto max-w-[1400px] px-5 py-6 md:px-8 md:py-8">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <button onClick={() => setCurrentStep(-1)} className="btn btn-ghost btn-sm mb-3 -ml-2">
              <ArrowLeft className="h-4 w-4" /> {language === 'fr' ? 'Retour au projet' : 'Back to project'}
            </button>
            <div className="eyebrow">Dashboard</div>
            <h1 className="page-title mt-1 truncate">{title}</h1>
            <p className="muted mt-1">
              {loading ? 'Claude is designing your dashboard…' : `${charts.length} visuals · designed by Claude, computed from your data`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {tableSelect}
            <button className="btn btn-secondary" onClick={() => setComposer(true)} disabled={loading}>
              <RefreshCw className="h-4 w-4" /> Regenerate
            </button>
            <ExportMenu sessionId={sessionId} tableName={targetTable} title={title} charts={charts} />
            <button className="btn btn-secondary" onClick={() => setEmbedOpen(true)} disabled={!charts.length || legacy}>
              <Share2 className="h-4 w-4" /> Share
            </button>
            <button className="btn btn-primary" onClick={() => setCurrentStep(6)} disabled={!charts.length}>
              <FileText className="h-4 w-4" /> Report
            </button>
          </div>
        </div>

        {legacy && !loading && (
          <div className="mb-6 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span className="flex-1">This dashboard was created with an older chart engine. Regenerate it to get the new interactive charts and exports.</span>
            <button className="btn btn-secondary btn-sm" onClick={handleGenerate}>Regenerate</button>
          </div>
        )}

        {loading ? (
          <DashboardSkeleton />
        ) : (
          <div className="space-y-6">
            {kpis.length > 0 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {kpis.map(({ c, i }, k) => (
                  <KpiSlot key={c.id || i} chart={c} index={k} onModify={() => setActiveIndex(i)} onDelete={() => removeChart(i)} />
                ))}
              </div>
            )}

            {visuals.length > 0 && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {visuals.map(({ c, i }, k) => (
                  <div key={c.id || i} className={c.span === 2 ? 'lg:col-span-2' : ''}>
                    <ChartCard
                      chart={c}
                      index={k}
                      height={c.type === 'table' ? 320 : 280}
                      actions={<ChartMenu onModify={() => setActiveIndex(i)} onDelete={() => removeChart(i)} />}
                    />
                  </div>
                ))}
              </div>
            )}

            {current?.insights?.length > 0 && (
              <section className="card p-6">
                <div className="mb-4 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-accent-600" />
                  <h2 className="text-[15px] font-semibold text-ink">Key insights</h2>
                </div>
                <ol className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                  {current.insights.map((text: string, idx: number) => (
                    <li key={idx} className="flex gap-3 text-sm leading-relaxed text-ink-soft">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-[11px] font-semibold tabular-nums text-ink-muted">
                        {idx + 1}
                      </span>
                      {text}
                    </li>
                  ))}
                </ol>
              </section>
            )}

            <div className="flex justify-center pt-2">
              <button className="btn btn-secondary" onClick={handleAddMore} disabled={loadingMore || legacy}>
                {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                {loadingMore ? 'Designing more charts…' : 'Suggest more charts'}
              </button>
            </div>
          </div>
        )}
      </div>

      {activeIndex !== null && charts[activeIndex] && (
        <ChartActionModal
          isOpen
          onClose={() => setActiveIndex(null)}
          chartIndex={activeIndex}
          chart={charts[activeIndex]}
          sessionId={sessionId}
          tableName={targetTable}
          onChartUpdated={replaceChart}
        />
      )}

      <EmbedModal
        isOpen={embedOpen}
        onClose={() => setEmbedOpen(false)}
        sessionId={sessionId}
        tableName={targetTable}
        defaultTitle={title}
        charts={charts}
        insights={current?.insights || []}
        embedId={current?.embed_id}
        onPublished={(id) => save({ ...current, embed_id: id })}
      />
    </div>
  );
};

const KpiSlot: React.FC<{ chart: any; index: number; onModify: () => void; onDelete: () => void }> = ({ chart, index, onModify, onDelete }) => (
  <ChartCard chart={chart} index={index} actions={<ChartMenu onModify={onModify} onDelete={onDelete} />} />
);
