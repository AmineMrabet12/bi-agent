import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Columns, Copy, HardDrive, Rows, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { useStore } from '../store/useStore';

interface DataSummaryProps {
  summary: any;
  isMultiTable?: boolean;
  tableName?: string;
  tablesData?: Record<string, any>;
  title?: string;
  isCleaned?: boolean;
  onReanalyze?: () => void;
}

const dtypeLabel = (dtype: string) => {
  const d = dtype.toLowerCase();
  if (d.startsWith('int') || d.startsWith('float')) return { text: 'Number', cls: 'bg-sky-50 text-sky-700' };
  if (d.startsWith('datetime')) return { text: 'Date', cls: 'bg-violet-50 text-violet-700' };
  if (d === 'bool') return { text: 'Boolean', cls: 'bg-amber-50 text-amber-700' };
  if (d === 'category') return { text: 'Category', cls: 'bg-emerald-50 text-emerald-700' };
  return { text: 'Text', cls: 'bg-zinc-100 text-zinc-600' };
};

export const DataSummary: React.FC<DataSummaryProps> = ({
  summary, isMultiTable, tablesData, title = 'Data summary', isCleaned = false, onReanalyze,
}) => {
  const { tableNames, selectedTable, setSelectedTable } = useStore();
  const [active, setActive] = useState(selectedTable || tableNames[0] || '');

  useEffect(() => {
    if (selectedTable && selectedTable !== active) setActive(selectedTable);
    else if (!selectedTable && tableNames.length > 0) setActive(tableNames[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTable, tableNames]);

  let data = summary;
  if (isMultiTable && tablesData && active && tablesData[active]?.summary) data = tablesData[active].summary;
  if (!data) return null;

  const [rows, cols] = (data.shape || [0, 0]).map((n: any) => Number(n) || 0);
  const missing = Object.values(data.missing_values || {}).reduce((s: number, v: any) => s + (Number(v) || 0), 0);
  const duplicates = Number(data.duplicates) || 0;
  const memoryMB = (Number(data.memory_usage) || 0) / (1024 * 1024);
  const missingCols = Object.entries(data.missing_percentage || {})
    .filter(([, p]: [string, any]) => Number(p) > 0)
    .sort((a: any, b: any) => b[1] - a[1]);
  const dtypes = Object.entries(data.dtypes || {});

  const stats = [
    { label: 'Rows', value: rows.toLocaleString(), icon: Rows },
    { label: 'Columns', value: cols.toLocaleString(), icon: Columns },
    { label: 'Missing values', value: missing.toLocaleString(), icon: AlertCircle, warn: missing > 0 },
    { label: 'Duplicate rows', value: duplicates.toLocaleString(), icon: Copy, warn: duplicates > 0 },
    { label: 'Memory', value: `${memoryMB < 0.01 ? '<0.01' : memoryMB.toFixed(2)} MB`, icon: HardDrive },
  ];

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      className="card p-5 md:p-6"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
          {isCleaned && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              <Check className="h-3 w-3" strokeWidth={3} /> Cleaned
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isMultiTable && tableNames.length > 1 && (
            <select
              value={active}
              onChange={(e) => {
                setActive(e.target.value);
                setSelectedTable(e.target.value);
              }}
              className="input h-8 w-auto py-0 text-sm"
            >
              {tableNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          )}
          {isCleaned && onReanalyze && (
            <button onClick={onReanalyze} className="btn btn-secondary btn-sm">
              <Sparkles className="h-3.5 w-3.5" /> Clean again
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-zinc-200 bg-zinc-200 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map(({ label, value, icon: Icon, warn }) => (
          <div key={label} className="bg-white px-4 py-3.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
              <Icon className="h-3.5 w-3.5" /> {label}
            </div>
            <div className={`mt-1 text-xl font-semibold tabular-nums ${warn ? 'text-amber-700' : 'text-ink'}`}>{value}</div>
          </div>
        ))}
      </div>

      <div className={`mt-4 grid gap-4 ${missingCols.length ? 'md:grid-cols-2' : ''}`}>
        {missingCols.length > 0 && (
          <div className="rounded-xl border border-zinc-200 p-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">Missing values by column</h3>
            <div className="max-h-48 space-y-2.5 overflow-y-auto pr-1">
              {missingCols.map(([col, pct]: [string, any]) => (
                <div key={col}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="truncate text-ink-soft">{col}</span>
                    <span className="tabular-nums font-medium text-amber-700">{Number(pct).toFixed(1)}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.min(100, Number(pct))}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {dtypes.length > 0 && (
          <div className="rounded-xl border border-zinc-200 p-4">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-muted">Columns ({dtypes.length})</h3>
            <div className={`max-h-48 overflow-y-auto pr-1 ${missingCols.length ? '' : 'grid gap-x-8 sm:grid-cols-2'}`}>
              {dtypes.map(([col, dtype]: [string, any]) => {
                const t = dtypeLabel(String(dtype));
                return (
                  <div key={col} className="flex items-center justify-between gap-3 border-b border-zinc-100 py-1.5 text-sm last:border-0">
                    <span className="truncate text-ink-soft" title={col}>{col}</span>
                    <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${t.cls}`} title={String(dtype)}>{t.text}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </motion.section>
  );
};
