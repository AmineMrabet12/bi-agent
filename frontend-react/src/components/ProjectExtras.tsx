/** Project home additions: live-data status with "Refresh now", and version history. */
import React, { useEffect, useState } from 'react';
import { History, Loader2, Radio, RefreshCw, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { listVersions, refreshProject, restoreVersion } from '../services/platform';
import { errorMessage } from '../services/api';
import { openProject, relativeTime } from '../lib/projects';
import { canEdit, useCurrentWorkspace } from '../lib/workspace';
import { Drawer, Empty } from './Drawer';

const tr = (lang: string, en: string, fr: string) => (lang === 'fr' ? fr : en);

export const LiveDataBar: React.FC = () => {
  const { currentProjectId, currentProjectName, dataSourceId, lastRefreshedAt, language } = useStore();
  const editable = canEdit(useCurrentWorkspace());
  const [busy, setBusy] = useState(false);
  if (!currentProjectId || !dataSourceId) return null;

  const refresh = async () => {
    setBusy(true);
    try {
      const r = await refreshProject(currentProjectId);
      await openProject(currentProjectId, currentProjectName || '');
      toast.success(tr(language, `Updated: ${r.rows.toLocaleString()} rows`, `Mis à jour : ${r.rows.toLocaleString('fr-FR')} lignes`));
    } catch (err) {
      toast.error(await errorMessage(err, 'Refresh failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-900">
      <Radio className="h-4 w-4 shrink-0" />
      <span className="flex-1">
        {tr(language, 'Live data', 'Données en direct')}
        {lastRefreshedAt && <> · {tr(language, 'updated', 'mis à jour')} {relativeTime(lastRefreshedAt, language)}</>}
        <span className="text-emerald-800/80"> · {tr(language, 'dashboards, client links, reports and alerts follow every refresh.', 'tableaux, liens clients, rapports et alertes suivent chaque actualisation.')}</span>
      </span>
      {editable && (
        <button className="btn btn-secondary btn-sm" onClick={refresh} disabled={busy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} {tr(language, 'Refresh now', 'Actualiser')}
        </button>
      )}
    </div>
  );
};

export const HistoryButton: React.FC = () => {
  const { currentProjectId, currentProjectName, language } = useStore();
  const editable = canEdit(useCurrentWorkspace());
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => {
    if (open && currentProjectId) listVersions(currentProjectId).then(setItems).catch(() => setItems([]));
  }, [open, currentProjectId]);
  if (!currentProjectId) return null;

  const restore = async (v: any) => {
    if (!window.confirm(tr(language, 'Restore this version? The current one is kept in the history.', 'Restaurer cette version ? La version actuelle reste dans l’historique.'))) return;
    try {
      await restoreVersion(currentProjectId, v.id);
      await openProject(currentProjectId, currentProjectName || v.name);
      setOpen(false);
      toast.success(tr(language, 'Version restored', 'Version restaurée'));
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not restore'));
    }
  };

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn btn-ghost btn-sm"><History className="h-4 w-4" /> {tr(language, 'History', 'Historique')}</button>
      <Drawer open={open} onClose={() => setOpen(false)} title={tr(language, 'Version history', 'Historique des versions')}
        subtitle={tr(language, 'A version is kept each time the project is saved (last 30).', 'Une version est gardée à chaque enregistrement (30 dernières).')}>
        {!items ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : !items.length ? (
          <Empty>{tr(language, 'No earlier versions yet.', 'Pas encore de version antérieure.')}</Empty>
        ) : (
          <ol className="space-y-2">
            {items.map((v) => (
              <li key={v.id} className="flex items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-ink">{v.label || v.name}</div>
                  <div className="text-xs text-ink-muted" title={v.created_at}>
                    {relativeTime(v.created_at, language)}{v.author && ` · ${v.author}`}
                  </div>
                </div>
                {editable && (
                  <button className="btn btn-ghost btn-sm" onClick={() => restore(v)}><RotateCcw className="h-3.5 w-3.5" /> {tr(language, 'Restore', 'Restaurer')}</button>
                )}
              </li>
            ))}
          </ol>
        )}
      </Drawer>
    </>
  );
};
