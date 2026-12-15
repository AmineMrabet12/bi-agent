import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { errorMessage, exportDashboard } from '../services/api';
import { exportPptx } from '../services/platform';

interface Props {
  sessionId: string | null;
  tableName?: string;
  title: string;
  charts: any[];
  insights?: string[];
}

type Target = 'pptx' | 'powerbi' | 'quicksight';
const OPTIONS: { id: Target; label: string; hint: string; mark: string }[] = [
  { id: 'pptx', label: 'PowerPoint', hint: 'Slides with native, editable charts and insights', mark: 'PPT' },
  { id: 'powerbi', label: 'Power BI', hint: 'Project (.pbip): open in Desktop, save as .pbix', mark: 'PBI' },
  { id: 'quicksight', label: 'Amazon QuickSight', hint: 'Dataset, analysis & dashboard definitions + deploy script', mark: 'QS' },
];

export const ExportMenu: React.FC<Props> = ({ sessionId, tableName, title, charts, insights = [] }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const run = async (target: Target) => {
    if (target === 'pptx') {
      setBusy(target);
      try {
        await exportPptx({ session_id: sessionId, table_name: tableName, title, charts, insights });
        toast.success('PowerPoint downloaded');
        setOpen(false);
      } catch (err) {
        toast.error(await errorMessage(err, 'Export failed'));
      } finally {
        setBusy(null);
      }
      return;
    }
    if (!sessionId) {
      toast.error('Your data session has expired. Please re-upload the data.');
      return;
    }
    setBusy(target);
    try {
      await exportDashboard(target, sessionId, charts, title, tableName);
      toast.success(target === 'powerbi' ? 'Power BI project downloaded' : 'QuickSight bundle downloaded');
      setOpen(false);
    } catch (err) {
      toast.error(await errorMessage(err, 'Export failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button className="btn btn-secondary" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Download className="h-4 w-4" />
        Export
        <ChevronDown className="h-3.5 w-3.5 text-ink-faint" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-80 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl animate-rise-in">
          {OPTIONS.map((o) => (
            <button
              key={o.id}
              role="menuitem"
              disabled={!!busy}
              onClick={() => run(o.id)}
              className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-zinc-50 disabled:opacity-60"
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-[10px] font-bold tracking-wide text-ink-soft">
                {busy === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : o.mark}
              </span>
              <span>
                <span className="block text-sm font-medium text-ink">{o.label}</span>
                <span className="block text-xs text-ink-muted">{o.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
