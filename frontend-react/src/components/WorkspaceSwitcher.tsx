/** Sidebar control to see which workspace (team) you are in, switch, or create one. */
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Plus, Settings } from 'lucide-react';
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { createWorkspace } from '../services/platform';
import { errorMessage } from '../services/api';
import { loadWorkspaces, switchWorkspace, useCurrentWorkspace } from '../lib/workspace';
import { Modal } from './Modal';

export const WorkspaceSwitcher: React.FC<{ guard: (fn: () => void) => void; onNavigate?: () => void }> = ({ guard, onNavigate }) => {
  const { workspaces, language, openSettings } = useStore();
  const current = useCurrentWorkspace();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const fr = language === 'fr';

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!current) return null;

  const create = async () => {
    try {
      const ws = await createWorkspace(name.trim());
      await loadWorkspaces();
      setCreating(false);
      setName('');
      guard(() => { switchWorkspace(ws.id); openSettings('members'); onNavigate?.(); });
      toast.success(fr ? 'Espace créé' : 'Workspace created');
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not create the workspace'));
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        data-tour="workspace"
        className="flex w-full items-center gap-2.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-left hover:bg-zinc-50"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-900 text-[11px] font-semibold text-white"
          style={current.brand.accent ? { background: current.brand.accent } : undefined}>
          {current.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{current.name}</span>
          <span className="block truncate text-[11px] text-ink-muted">{current.plan_label} · <span className="capitalize">{current.role}</span></span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl animate-rise-in">
          {workspaces.map((w) => (
            <button key={w.id}
              onClick={() => { setOpen(false); if (w.id !== current.id) guard(() => { switchWorkspace(w.id); onNavigate?.(); }); }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-ink-soft hover:bg-zinc-50">
              <span className="min-w-0 flex-1 truncate">{w.name}</span>
              {w.id === current.id && <Check className="h-3.5 w-3.5 text-accent-600" />}
            </button>
          ))}
          <div className="my-1 border-t border-zinc-100" />
          <button onClick={() => { setOpen(false); openSettings('workspace'); onNavigate?.(); }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-ink-soft hover:bg-zinc-50">
            <Settings className="h-3.5 w-3.5" /> {fr ? 'Paramètres et membres' : 'Settings & members'}
          </button>
          <button onClick={() => { setOpen(false); setCreating(true); }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-ink-soft hover:bg-zinc-50">
            <Plus className="h-3.5 w-3.5" /> {fr ? 'Nouvel espace d’équipe' : 'New team workspace'}
          </button>
        </div>
      )}
      <Modal isOpen={creating} onClose={() => setCreating(false)} title={fr ? 'Nouvel espace d’équipe' : 'New team workspace'} size="sm">
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) create(); }}>
          <p className="text-sm text-ink-muted">{fr ? 'Un espace partagé pour une équipe ou un client : projets, sources et métriques communs.' : 'A shared space for a team or a client: shared projects, data sources and metrics.'}</p>
          <label className="label mt-4">{fr ? 'Nom' : 'Name'}</label>
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Acme Corp" />
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setCreating(false)}>{fr ? 'Annuler' : 'Cancel'}</button>
            <button className="btn btn-primary" disabled={!name.trim()}>{fr ? 'Créer' : 'Create'}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
