/** Extra ways to start a project: a saved live data source, or an industry template with sample data. */
import React, { useEffect, useState } from 'react';
import { Database, LayoutTemplate, Loader2, Plug } from 'lucide-react';
import { DataSource, listDataSources, listTemplates, loadDataSource, loadTemplateSample } from '../services/platform';
import { errorMessage } from '../services/api';
import { useStore } from '../store/useStore';
import { applyImport } from '../lib/importer';
import { relativeTime } from '../lib/projects';

/** `run` wraps the import so the dialog can ask before replacing unsaved work. */
type Runner = (action: () => Promise<void>) => void;

export const LiveSourcePicker: React.FC<{ run: Runner }> = ({ run }) => {
  const { user, setIsAuthModalOpen, openSettings, setErrorPopup, setCurrentStep } = useStore();
  const [items, setItems] = useState<DataSource[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { if (user) listDataSources().then(setItems).catch(() => setItems([])); }, [user]);

  if (!user) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-ink-muted">Sign in to connect live data sources that refresh automatically.</p>
        <button className="btn btn-primary mt-3" onClick={() => setIsAuthModalOpen(true)}>Sign in</button>
      </div>
    );
  }
  const pick = (s: DataSource) =>
    run(async () => {
      setBusy(s.id);
      try {
        applyImport(await loadDataSource(s.id), { dataSourceId: s.id });
      } catch (err) {
        setErrorPopup(await errorMessage(err, 'Could not load the data'));
      } finally {
        setBusy(null);
      }
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        Projects built from a connected source stay live: their dashboards, client links, reports and alerts update on the source's schedule.
      </p>
      {!items ? <Loader2 className="h-5 w-5 animate-spin text-ink-muted" /> : !items.length ? (
        <div className="rounded-xl border border-dashed border-zinc-200 p-8 text-center">
          <Plug className="mx-auto h-6 w-6 text-ink-faint" />
          <p className="mt-2 text-sm font-medium text-ink">No connected sources yet</p>
          <p className="mt-1 text-xs text-ink-muted">Google Sheets, Stripe, Shopify, HubSpot, GA4, BigQuery, Snowflake or SQL.</p>
          <button className="btn btn-primary btn-sm mt-4" onClick={() => { setCurrentStep(-1); openSettings('sources'); }}>Connect a source</button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((s) => (
            <button key={s.id} disabled={!!busy} onClick={() => pick(s)}
              className="flex items-start gap-3 rounded-xl border border-zinc-200 p-4 text-left transition-colors hover:border-accent-300 hover:bg-accent-50/40 disabled:opacity-60">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100">
                {busy === s.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4 text-ink-muted" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-ink">{s.name}</span>
                <span className="block text-xs text-ink-muted">{s.kind_label} · {s.schedule === 'manual' ? 'manual refresh' : `refreshes ${s.schedule}`}</span>
                {s.last_run_at && <span className="block text-xs text-ink-faint">Last run {relativeTime(s.last_run_at, 'en')}</span>}
              </span>
            </button>
          ))}
          <button className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-200 p-4 text-sm text-ink-muted hover:bg-zinc-50"
            onClick={() => { setCurrentStep(-1); openSettings('sources'); }}>
            <Plug className="h-4 w-4" /> Connect another source
          </button>
        </div>
      )}
    </div>
  );
};

export const TemplatePicker: React.FC<{ run: Runner }> = ({ run }) => {
  const { setErrorPopup, setCurrentProjectName } = useStore();
  const [items, setItems] = useState<any[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { listTemplates().then(setItems).catch(() => setItems([])); }, []);

  const pick = (t: any) =>
    run(async () => {
      setBusy(t.id);
      try {
        const res = await loadTemplateSample(t.id);
        applyImport(res, { templateId: t.id });
        setCurrentProjectName(t.name);
      } catch (err) {
        setErrorPopup(await errorMessage(err, 'Could not load the template'));
      } finally {
        setBusy(null);
      }
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-muted">
        Start from a ready-made model for your industry. It loads realistic sample data so you can see the finished dashboard,
        and Claude follows the template's KPIs when you generate it. Swap in your own data any time.
      </p>
      {!items ? <Loader2 className="h-5 w-5 animate-spin text-ink-muted" /> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((t) => (
            <button key={t.id} disabled={!!busy} onClick={() => pick(t)}
              className="flex flex-col items-start rounded-xl border border-zinc-200 p-4 text-left transition-colors hover:border-accent-300 hover:bg-accent-50/40 disabled:opacity-60">
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                {busy === t.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <LayoutTemplate className="h-4 w-4 text-accent-600" />}
                {t.name}
              </span>
              <span className="mt-1 text-xs leading-relaxed text-ink-muted">{t.description}</span>
              {t.industry && <span className="mt-2 text-[11px] text-ink-faint">{t.industry}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
