import React, { useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Send, Wrench } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from './Modal';
import { ChartBody } from './charts/Charts';
import { chartAction, errorMessage } from '../services/api';
import { useStore } from '../store/useStore';

type Action = 'regenerate' | 'fix' | 'verify' | 'custom';

interface ChartActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  chartIndex: number;
  chart: any;
  sessionId: string | null;
  tableName?: string;
  onChartUpdated: (newChart: any) => void;
}

const ACTIONS: { id: Exclude<Action, 'custom'>; label: string; hint: string; icon: React.ElementType }[] = [
  { id: 'regenerate', label: 'Try another view', hint: 'A different angle on the same question', icon: RefreshCw },
  { id: 'fix', label: 'Fix', hint: 'Repair wrong columns or aggregation', icon: Wrench },
  { id: 'verify', label: 'Verify', hint: 'Check the chart answers its title', icon: CheckCircle2 },
];

export const ChartActionModal: React.FC<ChartActionModalProps> = ({
  isOpen, onClose, chartIndex, chart, sessionId, tableName, onChartUpdated,
}) => {
  const { dataDictionary } = useStore();
  const [request, setRequest] = useState('');
  const [busy, setBusy] = useState<Action | null>(null);

  const run = async (action: Action) => {
    if (!sessionId) {
      toast.error('Your data session has expired. Please re-upload the data.');
      return;
    }
    if (action === 'custom' && !request.trim()) return;
    setBusy(action);
    try {
      const res = await chartAction(sessionId, chartIndex, action, action === 'custom' ? request : undefined, tableName, dataDictionary, chart);
      if (!res.chart) throw new Error('No chart returned');
      onChartUpdated(res.chart);
      toast.success('Chart updated');
      setRequest('');
      onClose();
    } catch (err) {
      toast.error(await errorMessage(err, 'The chart could not be updated'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Edit chart with AI" size="lg">
      <div className="grid gap-6 md:grid-cols-[1.2fr_1fr]">
        <div className="rounded-xl border border-zinc-200 p-4">
          <div className="mb-3 truncate text-sm font-semibold text-ink">{chart?.title}</div>
          <div className="h-[240px]">
            <ChartBody chart={chart} />
          </div>
        </div>
        <div className="space-y-4">
          <div>
            <label className="label">Describe the change</label>
            <textarea
              className="textarea h-24"
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) run('custom');
              }}
              placeholder="e.g. Show the top 10 only, split by region, switch to a line chart…"
              maxLength={2000}
            />
            <button className="btn btn-accent mt-2 w-full" onClick={() => run('custom')} disabled={!!busy || !request.trim()}>
              {busy === 'custom' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Apply change
            </button>
          </div>
          <div className="space-y-1.5 border-t border-zinc-100 pt-4">
            {ACTIONS.map(({ id, label, hint, icon: Icon }) => (
              <button
                key={id}
                onClick={() => run(id)}
                disabled={!!busy}
                className="flex w-full items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50 disabled:opacity-60"
              >
                {busy === id ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : <Icon className="h-4 w-4 text-ink-muted" />}
                <span>
                  <span className="block text-sm font-medium text-ink">{label}</span>
                  <span className="block text-xs text-ink-muted">{hint}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
};
