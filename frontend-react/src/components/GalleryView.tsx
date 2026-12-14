import React, { useMemo, useState } from 'react';
import { FolderOpen, Info, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { deleteProject, errorMessage } from '../services/api';
import { useStore } from '../store/useStore';
import { Modal } from './Modal';
import { openProject, projectColor, projectProgress, relativeTime, useProjects, ProjectSummary } from '../lib/projects';

type Filter = 'all' | 'progress' | 'done';

/** "All projects": every saved project as a card, with progress, filters and search. */
export const GalleryView: React.FC = () => {
  const { user, language, setIsAuthModalOpen, reset, setCurrentStep, bumpProjects, currentProjectId, setCurrentProjectId, setCurrentProjectName } = useStore();
  const fr = language === 'fr';
  const { projects, loading } = useProjects();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [toDelete, setToDelete] = useState<ProjectSummary | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      const prog = projectProgress(p.steps, language);
      if (filter === 'done' && !prog.complete) return false;
      if (filter === 'progress' && prog.complete) return false;
      return !q || p.name.toLowerCase().includes(q);
    });
  }, [projects, filter, query, language]);

  const open = async (p: ProjectSummary) => {
    setOpening(p.id);
    try {
      await openProject(p.id, p.name);
    } catch {
      toast.error(fr ? "Impossible d'ouvrir ce projet" : 'Could not open this project');
    } finally {
      setOpening(null);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    let error: string | null = null;
    try {
      await deleteProject(toDelete.id);
    } catch (err) {
      error = await errorMessage(err, 'Delete failed');
    }
    if (error) toast.error(error);
    else {
      toast.success(fr ? 'Projet supprimé' : 'Project deleted');
      if (toDelete.id === currentProjectId) {
        setCurrentProjectId(null);
        setCurrentProjectName(null);
      }
      bumpProjects();
    }
    setToDelete(null);
  };

  const newProject = () => {
    reset();
    setCurrentStep(0);
  };

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="card max-w-sm p-6 text-center">
          <FolderOpen className="mx-auto h-6 w-6 text-ink-faint" />
          <h1 className="mt-3 text-base font-semibold text-ink">{fr ? 'Connectez-vous pour voir vos projets' : 'Sign in to see your projects'}</h1>
          <p className="mt-1 text-sm text-ink-muted">{fr ? 'Les projets enregistrés sont liés à votre compte.' : 'Saved projects are tied to your account.'}</p>
          <button onClick={() => setIsAuthModalOpen(true)} className="btn btn-accent mt-4">{fr ? 'Se connecter' : 'Sign in'}</button>
        </div>
      </div>
    );
  }

  const FILTERS: [Filter, string][] = [
    ['all', fr ? 'Tous' : 'All'],
    ['progress', fr ? 'En cours' : 'In progress'],
    ['done', fr ? 'Terminés' : 'Completed'],
  ];

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 md:px-8 md:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">{fr ? 'Projets' : 'Projects'}</h1>
            <p className="mt-1 text-sm text-ink-muted">
              {fr ? `${projects.length} projet${projects.length > 1 ? 's' : ''} enregistré${projects.length > 1 ? 's' : ''}` : `${projects.length} saved project${projects.length === 1 ? '' : 's'}`}
            </p>
          </div>
          <button onClick={newProject} className="btn btn-accent"><Plus className="h-4 w-4" /> {fr ? 'Nouveau projet' : 'New project'}</button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${filter === k ? 'bg-ink text-white' : 'border border-zinc-200 bg-white text-ink-soft hover:bg-zinc-50'}`}
            >
              {label}
            </button>
          ))}
          <label className="ml-auto flex w-full items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 sm:w-64">
            <Search className="h-3.5 w-3.5 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={fr ? 'Rechercher par nom' : 'Search by name'}
              className="w-full bg-transparent text-sm focus:outline-none"
            />
          </label>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-xs leading-relaxed text-ink-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {fr
            ? 'Pour votre sécurité, les projets gardent vos résultats mais pas vos données brutes : réimportez le fichier pour relancer des étapes IA.'
            : 'For your security, projects keep your results but not your raw data: re-import the file to run new AI steps.'}
        </div>

        {loading && !projects.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => <div key={i} className="skeleton h-44 rounded-2xl" />)}
          </div>
        ) : !list.length ? (
          <div className="card border-dashed p-10 text-center">
            <div className="text-sm font-semibold text-ink">{projects.length ? (fr ? 'Aucun résultat' : 'No matching project') : (fr ? 'Aucun projet pour le moment' : 'No projects yet')}</div>
            <p className="mt-1 text-sm text-ink-muted">{fr ? 'Enregistrez un espace de travail pour le retrouver ici.' : 'Save a workspace to find it here.'}</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => {
              const prog = projectProgress(p.steps, language);
              const color = projectColor(p.id);
              return (
                <div key={p.id} className="card card-hover group relative flex flex-col gap-3 p-4">
                  <button onClick={() => open(p)} className="absolute inset-0 rounded-2xl" aria-label={`${fr ? 'Ouvrir' : 'Open'} ${p.name}`} />
                  <div className="flex h-20 items-end gap-1.5 rounded-xl bg-zinc-50 px-4 pb-3 pt-4" aria-hidden>
                    {Array.from({ length: 7 }, (_, i) => (
                      <span
                        key={i}
                        className="flex-1 rounded-t"
                        style={{ height: `${30 + ((i * 37 + p.id.charCodeAt(i % p.id.length)) % 60)}%`, background: color, opacity: i < prog.done ? 0.85 : 0.18 }}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-white" style={{ background: color }}>
                      {(p.name.trim()[0] || '?').toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink">{p.name}</div>
                      <div className="text-xs text-ink-faint">{fr ? 'Modifié' : 'Edited'} {relativeTime(p.updated_at, language)}</div>
                    </div>
                    {opening === p.id && <Loader2 className="h-4 w-4 animate-spin text-ink-muted" />}
                    <button
                      onClick={() => setToDelete(p)}
                      className="btn-icon relative z-10 opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
                      aria-label={fr ? 'Supprimer' : 'Delete'}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${prog.complete ? 'bg-emerald-50 text-emerald-700' : 'bg-accent-50 text-accent-700'}`}>{prog.label}</span>
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100">
                      <span className={`block h-full rounded-full ${prog.complete ? 'bg-emerald-500' : 'bg-accent-600'}`} style={{ width: `${(prog.done / prog.total) * 100}%` }} />
                    </span>
                    <span className="text-[11px] tabular-nums text-ink-muted">{prog.done}/{prog.total}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <Modal isOpen={!!toDelete} onClose={() => setToDelete(null)} title={fr ? 'Supprimer le projet ?' : 'Delete project?'} size="sm">
        <p className="text-sm leading-relaxed text-ink-muted">
          {fr ? `« ${toDelete?.name} » sera supprimé définitivement. Les tableaux de bord intégrés restent en ligne tant que leur lien n'est pas révoqué.` : `"${toDelete?.name}" will be deleted permanently. Embedded dashboards stay online until their link is revoked.`}
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button className="btn btn-secondary" onClick={() => setToDelete(null)}>{fr ? 'Annuler' : 'Cancel'}</button>
          <button className="btn btn-danger" onClick={remove}>{fr ? 'Supprimer' : 'Delete'}</button>
        </div>
      </Modal>
    </div>
  );
};
