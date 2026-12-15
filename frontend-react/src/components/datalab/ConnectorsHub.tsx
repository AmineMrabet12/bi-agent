/** Data Lab · Connectors: connected cloud accounts, cloud providers and other data sources. */
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Cloud, Loader2, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '../Modal';
import { ProviderLogo } from './ProviderLogo';
import { AwsConnectFlow } from './AwsConnectFlow';
import { errorMessage } from '../../services/api';
import {
  CloudConnection, ConnectionStatus, LabProvider, deleteConnection, listConnections, listProviders, verifyConnection,
} from '../../services/datalab';
import { useStore } from '../../store/useStore';
import { canEdit, useCurrentWorkspace } from '../../lib/workspace';
import { relativeTime } from '../../lib/projects';

const STATUS_STYLE: Record<ConnectionStatus, string> = {
  connected: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  pending: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  error: 'bg-red-50 text-red-700 ring-red-600/20',
  managed: 'bg-accent-50 text-accent-700 ring-accent-600/20',
};

const OTHER_SOURCES = [
  { id: 'snowflake', label: 'Snowflake' },
  { id: 'bigquery', label: 'BigQuery' },
  { id: 'sql', label: 'PostgreSQL · MySQL · SQL Server' },
];

export const ConnectorsHub: React.FC = () => {
  const { t } = useTranslation();
  const { language, openSettings, workspaceId } = useStore();
  const ws = useCurrentWorkspace();
  const editable = canEdit(ws);
  const cap: number = ws?.limits?.lab_connections ?? 0;
  const [providers, setProviders] = useState<LabProvider[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [connections, setConnections] = useState<CloudConnection[] | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [verifying, setVerifying] = useState<string | null>(null);
  const [removing, setRemoving] = useState<CloudConnection | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([listProviders(), listConnections()]);
      setProviders(p.providers);
      setRegions(p.regions);
      setConnections(c);
    } catch (e) {
      toast.error(await errorMessage(e));
      setConnections([]);
    }
  }, []);

  useEffect(() => { setConnections(null); load(); }, [load, workspaceId]);

  const upsert = (c: CloudConnection) =>
    setConnections((list) => (list?.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...(list || []), c]));

  const verify = async (c: CloudConnection) => {
    setVerifying(c.id);
    try {
      const r = await verifyConnection(c.id);
      upsert(r.connection);
      if (r.ok) toast.success(t('lab.aws.ok', { buckets: r.buckets ?? 0, databases: r.databases ?? 0 }));
      else toast.error(r.error || t('lab.aws.failed'));
    } catch (e) {
      toast.error(await errorMessage(e));
    } finally {
      setVerifying(null);
    }
  };

  const remove = async () => {
    if (!removing) return;
    try {
      await deleteConnection(removing.id);
      setConnections((list) => (list || []).filter((x) => x.id !== removing.id));
      toast.success(t('lab.removed'));
    } catch (e) {
      toast.error(await errorMessage(e));
    } finally {
      setRemoving(null);
    }
  };

  const count = connections?.length ?? 0;
  const atCap = cap >= 0 && count >= cap;
  const canConnect = editable && !atCap;
  const connectHint = !editable ? t('lab.viewerNote') : atCap ? (cap === 0 ? t('lab.planNote') : t('lab.planLimit', { count: cap })) : undefined;

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-zinc-950 px-6 py-8 text-white md:px-10 md:py-10">
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-accent-500/25 blur-3xl" />
        <Cloud className="h-6 w-6 text-accent-300" />
        <h2 className="mt-3 max-w-xl text-2xl font-semibold tracking-tight text-white md:text-3xl">{t('lab.heroTitle')}</h2>
        <p className="mt-2 max-w-xl text-sm text-zinc-300">{t('lab.heroBody')}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn bg-white/10 text-white/60 ring-1 ring-white/15" disabled title={t('lab.createLabSoon')}>
            {t('lab.createLab')}
          </button>
          <button className="btn bg-white text-zinc-950 hover:bg-zinc-100 disabled:opacity-50" disabled={!canConnect}
            title={connectHint} onClick={() => setConnectOpen(true)}>
            <Plus className="h-4 w-4" /> {t('lab.connectAccount')}
          </button>
        </div>
        {connectHint && (
          <p className="mt-3 text-xs text-zinc-400">
            {connectHint}{' '}
            {editable && atCap && (
              <button className="font-medium text-white underline underline-offset-2" onClick={() => openSettings('billing')}>{t('lab.upgrade')}</button>
            )}
          </p>
        )}
      </section>

      {/* Connections */}
      <section>
        <h3 className="text-sm font-semibold text-ink">{t('lab.connections')}</h3>
        <div className="card mt-3 overflow-x-auto">
          {connections === null ? (
            <div className="space-y-2 p-4">{[0, 1].map((i) => <div key={i} className="skeleton h-10 rounded-lg" />)}</div>
          ) : !connections.length ? (
            <p className="px-4 py-8 text-center text-sm text-ink-muted">{t('lab.noConnections')}</p>
          ) : (
            <table className="w-full min-w-[760px] whitespace-nowrap text-sm">
              <thead>
                <tr className="border-b border-zinc-100 text-left text-xs text-ink-muted">
                  <th className="px-4 py-2.5 font-medium">{t('lab.colName')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('lab.colMode')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('lab.colAccount')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('lab.colStatus')}</th>
                  <th className="px-3 py-2.5 text-right font-medium">{t('lab.colDatasets')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('lab.colChecked')}</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {connections.map((c) => (
                  <tr key={c.id} className="border-b border-zinc-100 last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <ProviderLogo id={c.provider} size="sm" />
                        <span className="font-medium text-ink">{c.name}</span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-ink-soft">{c.mode === 'managed' ? t('lab.modeManaged') : t('lab.modeByo')}</td>
                    <td className="px-3 py-3"><code className="text-xs text-ink-soft">{c.account_ref}</code> <span className="text-xs text-ink-muted">· {c.region}</span></td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[c.status]}`}
                        title={c.last_error || undefined}>
                        {t(`lab.status.${c.status}`)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink-soft">{c.datasets}</td>
                    <td className="px-3 py-3 text-xs text-ink-muted">{c.last_verified_at ? relativeTime(c.last_verified_at, language) : t('lab.never')}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <button className="btn btn-ghost btn-sm" disabled title={t('lab.browseSoon')}>
                          <Search className="h-3.5 w-3.5" /> {t('lab.browse')}
                        </button>
                        {editable && (
                          <>
                            <button className="btn btn-secondary btn-sm" disabled={verifying === c.id} onClick={() => verify(c)}>
                              {verifying === c.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                              {verifying === c.id ? t('lab.verifying') : t('lab.verify')}
                            </button>
                            <button className="btn-icon" aria-label={t('lab.remove')} title={t('lab.remove')} onClick={() => setRemoving(c)}>
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                      {c.status === 'error' && c.last_error && (
                        <p className="ml-auto mt-1 max-w-xs whitespace-normal text-right text-xs text-red-600">{c.last_error}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Providers */}
      <section>
        <h3 className="text-sm font-semibold text-ink">{t('lab.providers')}</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {(providers.length ? providers : [null, null, null]).map((p, i) =>
            !p ? <div key={i} className="skeleton h-44 rounded-xl" /> : (
              <div key={p.id} className="card flex flex-col p-4">
                <div className="flex items-center gap-3">
                  <ProviderLogo id={p.id} />
                  <div className="font-medium text-ink">{p.label}</div>
                </div>
                <p className="mt-3 flex-1 text-xs leading-relaxed text-ink-muted">{p.auth}</p>
                <div className="mt-3 flex flex-wrap gap-1">
                  {p.services.map((s) => <span key={s} className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] text-ink-soft">{s}</span>)}
                </div>
                <div className="mt-4 flex items-center justify-between">
                  {(() => {
                    const n = (connections || []).filter((c) => c.provider === p.id).length;
                    return n ? <span className="text-xs text-emerald-700">{t('lab.connectedCount', { count: n })}</span> : <span />;
                  })()}
                  {p.available ? (
                    <button className="btn btn-secondary btn-sm" disabled={!canConnect} title={connectHint} onClick={() => setConnectOpen(true)}>
                      {t('lab.connect')}
                    </button>
                  ) : (
                    <span className="text-xs text-ink-faint">{t('lab.comingLater')}</span>
                  )}
                </div>
              </div>
            ))}
        </div>
      </section>

      {/* Other sources */}
      <section>
        <h3 className="text-sm font-semibold text-ink">{t('lab.otherSources')}</h3>
        <p className="mt-1 text-xs text-ink-muted">{t('lab.otherSourcesBody')}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {OTHER_SOURCES.map((s) => (
            <button key={s.id} className="card card-hover flex items-center gap-3 p-3 text-left" onClick={() => openSettings('sources')}>
              <ProviderLogo id={s.id} size="sm" />
              <span className="flex-1 text-sm font-medium text-ink">{s.label}</span>
              <ArrowRight className="h-4 w-4 text-ink-faint" aria-label={t('lab.openSources')} />
            </button>
          ))}
        </div>
      </section>

      <AwsConnectFlow open={connectOpen} regions={regions} onClose={() => setConnectOpen(false)} onChanged={upsert} />

      <Modal isOpen={!!removing} onClose={() => setRemoving(null)} title={t('lab.removeTitle')} size="sm">
        <p className="text-sm text-ink-soft">{t('lab.removeBody')}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={() => setRemoving(null)}>{t('lab.cancel')}</button>
          <button className="btn btn-danger" onClick={remove}>{t('lab.remove')}</button>
        </div>
      </Modal>
    </div>
  );
};
