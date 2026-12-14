import React, { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, SkipForward } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from './Modal';
import { ChartCard, isLegacyChart } from './charts/Charts';
import { errorMessage, getDataQuality } from '../services/api';
import { useStore } from '../store/useStore';

const Stat: React.FC<{ label: string; value: string; tone?: 'warn' }> = ({ label, value, tone }) => (
  <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
    <div className="text-xs font-medium text-ink-muted">{label}</div>
    <div className={`mt-1 text-xl font-semibold tabular-nums ${tone === 'warn' ? 'text-amber-700' : 'text-ink'}`}>{value}</div>
  </div>
);

const ScoreRing: React.FC<{ label: string; value: number }> = ({ label, value }) => {
  const r = 22;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const color = v >= 90 ? '#008a17' : v >= 70 ? '#c27c00' : '#d92d20';
  return (
    <div className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-3">
      <svg width={54} height={54} className="-rotate-90">
        <circle cx={27} cy={27} r={r} fill="none" stroke="#f4f4f5" strokeWidth={5} />
        <circle
          cx={27} cy={27} r={r} fill="none" stroke={color} strokeWidth={5} strokeLinecap="round"
          strokeDasharray={`${(v / 100) * c} ${c}`}
          style={{ transition: 'stroke-dasharray 1s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <div>
        <div className="text-lg font-semibold tabular-nums text-ink">{Math.round(v)}%</div>
        <div className="text-xs text-ink-muted">{label}</div>
      </div>
    </div>
  );
};

export const DataQualityModal: React.FC = () => {
  const {
    sessionId, tableNames, isMultiTable, selectedTable, currentStep, setCurrentStep, updateStepStatus,
    setErrorPopup, dataQualityResults, setDataQualityResult, dataDictionary,
  } = useStore();
  const [loading, setLoading] = useState(false);
  const isOpen = currentStep === 2;
  const tableName = isMultiTable ? selectedTable || tableNames[0] : undefined;
  const dataKey = tableName || tableNames[0] || 'default';
  const stored = dataQualityResults?.[dataKey];
  const [data, setData] = useState<any>(stored || null);

  useEffect(() => setData(stored || null), [stored]);

  const generate = async () => {
    if (!sessionId) {
      setErrorPopup('No session found. Please upload data first.');
      return;
    }
    setLoading(true);
    try {
      const res = await getDataQuality(sessionId, tableName, dataDictionary);
      const next = { summary: res.summary, scores: res.scores, charts: res.charts || [] };
      setData(next);
      setDataQualityResult(next, dataKey);
      updateStepStatus('data_quality', 'completed');
    } catch (err) {
      setErrorPopup(await errorMessage(err, 'Failed to analyse data quality'));
    } finally {
      setLoading(false);
    }
  };

  const skip = () => {
    updateStepStatus('data_quality', 'skipped');
    setCurrentStep(-1);
    toast.success('Data quality step skipped');
  };

  const summary = data?.summary;
  const [rows, cols] = (summary?.shape || [0, 0]).map((n: any) => Number(n) || 0);
  const missing = Object.values(summary?.missing_values || {}).reduce((s: number, v: any) => s + (Number(v) || 0), 0);
  const duplicates = Number(summary?.duplicates) || 0;
  const scores: Record<string, number> = data?.scores || {};
  const charts = (data?.charts || []).filter((c: any) => !isLegacyChart(c));

  return (
    <Modal isOpen={isOpen} onClose={() => setCurrentStep(-1)} title="Data quality" size="xl">
      {!sessionId ? (
        <p className="muted">Upload data first to analyse its quality.</p>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={generate} disabled={loading} className="btn btn-accent">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {data ? 'Re-run analysis' : 'Analyse quality'}
            </button>
            <button onClick={skip} className="btn btn-ghost">
              <SkipForward className="h-4 w-4" /> Skip step
            </button>
            {isMultiTable && <span className="badge ml-auto">Table: {tableName}</span>}
          </div>

          {loading && (
            <div className="grid gap-4 md:grid-cols-2">
              {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[300px] rounded-xl" />)}
            </div>
          )}

          {!loading && !data && (
            <div className="rounded-xl border border-dashed border-zinc-200 px-6 py-12 text-center">
              <ShieldCheck className="mx-auto mb-3 h-6 w-6 text-ink-faint" />
              <p className="text-sm font-medium text-ink">Check completeness, duplicates and type consistency</p>
              <p className="muted mt-1">Claude picks the quality views that matter for this dataset.</p>
            </div>
          )}

          {!loading && data && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Stat label="Rows" value={rows.toLocaleString()} />
                <Stat label="Columns" value={cols.toLocaleString()} />
                <Stat label="Missing cells" value={missing.toLocaleString()} tone={missing ? 'warn' : undefined} />
                <Stat label="Duplicate rows" value={duplicates.toLocaleString()} tone={duplicates ? 'warn' : undefined} />
              </div>
              {Object.keys(scores).length > 0 && (
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {Object.entries(scores).map(([k, v]) => <ScoreRing key={k} label={k} value={Number(v)} />)}
                </div>
              )}
              {charts.length > 0 && (
                <div className="grid gap-4 lg:grid-cols-2">
                  {charts.map((c: any, i: number) => (
                    <div key={c.id || i} className={c.span === 2 ? 'lg:col-span-2' : ''}>
                      <ChartCard chart={c} index={i} height={260} />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
};
