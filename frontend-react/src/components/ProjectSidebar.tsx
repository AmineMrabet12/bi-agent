import React, { useMemo, useState } from 'react';
import { Check, FlaskConical, LayoutGrid, LogIn, Plus, Search, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { BrandMark } from './BrandMark';
import { Modal } from './Modal';
import { openProject, projectColor, projectProgress, useProjects } from '../lib/projects';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import { canEdit, useCurrentWorkspace } from '../lib/workspace';
import { DATA_LAB_TABS } from './datalab/DataLabView';

const COPY = {
  en: {
    newProject: 'New project',
    search: 'Search projects',
    all: 'All projects',
    recent: 'Recent projects',
    none: 'No saved projects yet. Save your work to find it here.',
    noMatch: 'No project matches your search.',
    signedOutTitle: 'Keep your projects',
    signedOutBody: 'Sign in to save projects and reopen them from this sidebar.',
    signIn: 'Sign in',
    current: 'Current workspace',
    unsaved: 'Not saved yet',
    discardTitle: 'Leave this workspace?',
    discardBody: 'Your current work is not saved as a project. Save it first, or continue and lose it.',
    saveFirst: 'Save first',
    discard: 'Continue without saving',
    loadError: 'Could not open this project',
    opened: (n: string) => `Opened ${n}`,
  },
  fr: {
    newProject: 'Nouveau projet',
    search: 'Rechercher un projet',
    all: 'Tous les projets',
    recent: 'Projets récents',
    none: "Aucun projet enregistré. Enregistrez votre travail pour le retrouver ici.",
    noMatch: 'Aucun projet ne correspond.',
    signedOutTitle: 'Gardez vos projets',
    signedOutBody: 'Connectez-vous pour enregistrer vos projets et les rouvrir depuis cette barre.',
    signIn: 'Se connecter',
    current: 'Espace de travail actuel',
    unsaved: 'Pas encore enregistré',
    discardTitle: 'Quitter cet espace ?',
    discardBody: "Votre travail actuel n'est pas enregistré. Enregistrez-le d'abord, ou continuez et perdez-le.",
    saveFirst: "Enregistrer d'abord",
    discard: 'Continuer sans enregistrer',
    loadError: "Impossible d'ouvrir ce projet",
    opened: (n: string) => `${n} ouvert`,
  },
};

const Avatar: React.FC<{ name: string; color: string }> = ({ name, color }) => (
  <span
    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-white"
    style={{ background: color }}
  >
    {(name.trim()[0] || '?').toUpperCase()}
  </span>
);

/** Left navigation: new project, search, all projects and the saved projects list. */
export const ProjectSidebar: React.FC<{ onNavigate?: () => void; className?: string }> = ({ onNavigate, className = '' }) => {
  const {
    user, language, currentView, setCurrentView, currentProjectId, currentProjectName, sessionId, steps,
    reset, setCurrentStep, setIsAuthModalOpen, setIsSaveModalOpen, dataLabTab, openDataLab,
  } = useStore();
  const { t } = useTranslation();
  const c = COPY[language === 'fr' ? 'fr' : 'en'];
  const { projects, loading } = useProjects();
  const editable = canEdit(useCurrentWorkspace());
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<(() => void) | null>(null);

  const filtered = useMemo(
    () => projects.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())),
    [projects, query],
  );

  // Work that exists only in this browser tab and would be lost by switching.
  const hasUnsavedWork = !!sessionId && !currentProjectId && steps[0]?.status === 'completed';
  const guard = (action: () => void) => {
    if (hasUnsavedWork) setPending(() => action);
    else action();
  };

  const startNew = () =>
    guard(() => {
      reset();
      setCurrentStep(0);
      onNavigate?.();
    });

  const open = (id: string, name: string) => {
    if (id === currentProjectId && currentView === 'workflow') {
      setCurrentStep(-1);
      onNavigate?.();
      return;
    }
    guard(async () => {
      try {
        await openProject(id, name);
        toast.success(c.opened(name));
        onNavigate?.();
      } catch {
        toast.error(c.loadError);
      }
    });
  };

  const liveProgress = projectProgress(steps, language);
  const showLiveDraft = !currentProjectId && steps[0]?.status === 'completed';

  return (
    <aside data-tour="projects" className={`flex h-full w-64 shrink-0 flex-col border-r border-zinc-200 bg-white ${className}`}>
      <div className="flex h-14 items-center justify-between px-4">
        <BrandMark />
        {onNavigate && (
          <button onClick={onNavigate} className="btn-icon md:hidden" aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="space-y-2 px-3 pt-2">
        {user && <WorkspaceSwitcher guard={guard} onNavigate={onNavigate} />}
        <button data-tour="new-project" onClick={startNew} disabled={!editable} title={editable ? undefined : 'Viewers cannot create projects'} className="btn btn-primary w-full justify-center">
          <Plus className="h-4 w-4" /> {c.newProject}
        </button>
        {user && (
          <label className="flex items-center gap-2 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-sm focus-within:border-accent-400">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={c.search}
              className="w-full bg-transparent text-sm text-ink placeholder:text-ink-faint focus:outline-none"
            />
          </label>
        )}
        <button
          onClick={() => {
            if (!user) return setIsAuthModalOpen(true);
            setCurrentView('gallery');
            onNavigate?.();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
            currentView === 'gallery' ? 'bg-zinc-100 font-medium text-ink' : 'text-ink-soft hover:bg-zinc-50 hover:text-ink'
          }`}
        >
          <LayoutGrid className="h-4 w-4 shrink-0 text-ink-muted" />
          <span className="flex-1">{c.all}</span>
          {user && projects.length > 0 && <span className="text-xs tabular-nums text-ink-faint">{projects.length}</span>}
        </button>
        {user && (
          <div>
            <button
              onClick={() => { openDataLab(); onNavigate?.(); }}
              aria-expanded={currentView === 'datalab'}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                currentView === 'datalab' ? 'bg-zinc-100 font-medium text-ink' : 'text-ink-soft hover:bg-zinc-50 hover:text-ink'
              }`}
            >
              <FlaskConical className="h-4 w-4 shrink-0 text-ink-muted" />
              <span className="flex-1">{t('lab.title')}</span>
            </button>
            {currentView === 'datalab' && (
              <div className="ml-[18px] mt-0.5 space-y-0.5 border-l border-zinc-200 pl-2">
                {DATA_LAB_TABS.map(({ id }) => (
                  <button
                    key={id}
                    onClick={() => { openDataLab(id); onNavigate?.(); }}
                    aria-current={dataLabTab === id ? 'page' : undefined}
                    className={`block w-full rounded-md px-2 py-1 text-left text-[13px] transition-colors ${
                      dataLabTab === id ? 'font-medium text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {t(`lab.tabs.${id}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {showLiveDraft && (
          <>
            <p className="eyebrow px-2.5 pb-1.5">{c.current}</p>
            <button
              onClick={() => { setCurrentView('workflow'); setCurrentStep(-1); onNavigate?.(); }}
              className={`mb-3 flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${currentView === 'workflow' ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}
            >
              <Avatar name={currentProjectName || 'U'} color="#a1a1aa" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{currentProjectName || (language === 'fr' ? 'Projet sans titre' : 'Untitled project')}</span>
                <span className="block truncate text-[11px] text-amber-700">{c.unsaved}</span>
              </span>
              <span className="text-[11px] tabular-nums text-ink-muted">{liveProgress.done}/{liveProgress.total}</span>
            </button>
          </>
        )}

        {user ? (
          <>
            <p className="eyebrow px-2.5 pb-1.5">{c.recent}</p>
            {loading && !projects.length ? (
              <div className="space-y-2 px-1">
                {[0, 1, 2].map((i) => <div key={i} className="skeleton h-9 rounded-lg" />)}
              </div>
            ) : !filtered.length ? (
              <p className="px-2.5 py-2 text-xs leading-relaxed text-ink-muted">{projects.length ? c.noMatch : c.none}</p>
            ) : (
              filtered.map((p) => {
                const active = p.id === currentProjectId && currentView === 'workflow';
                const prog = projectProgress(p.steps, language);
                return (
                  <button
                    key={p.id}
                    onClick={() => open(p.id, p.name)}
                    aria-current={active ? 'page' : undefined}
                    className={`mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${active ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}
                  >
                    <Avatar name={p.name} color={projectColor(p.id)} />
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate text-sm text-ink ${active ? 'font-semibold' : 'font-medium'}`}>{p.name}</span>
                      <span className={`block truncate text-[11px] ${prog.complete ? 'text-emerald-700' : 'text-ink-muted'}`}>{prog.label}</span>
                    </span>
                    {prog.complete ? (
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-50">
                        <Check className="h-2.5 w-2.5 text-emerald-600" strokeWidth={3} />
                      </span>
                    ) : (
                      <span className="text-[11px] tabular-nums text-ink-muted">{prog.done}/{prog.total}</span>
                    )}
                  </button>
                );
              })
            )}
          </>
        ) : (
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-3.5">
            <div className="text-sm font-semibold text-ink">{c.signedOutTitle}</div>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">{c.signedOutBody}</p>
            <button onClick={() => setIsAuthModalOpen(true)} className="btn btn-secondary btn-sm mt-3 w-full justify-center">
              <LogIn className="h-3.5 w-3.5" /> {c.signIn}
            </button>
          </div>
        )}
      </div>

      <Modal isOpen={!!pending} onClose={() => setPending(null)} title={c.discardTitle} size="sm">
        <p className="text-sm leading-relaxed text-ink-muted">{c.discardBody}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button className="btn btn-secondary" onClick={() => { const a = pending; setPending(null); a?.(); }}>
            {c.discard}
          </button>
          <button
            className="btn btn-accent"
            onClick={() => {
              setPending(null);
              if (!user) setIsAuthModalOpen(true);
              else setIsSaveModalOpen(true);
            }}
          >
            {c.saveFirst}
          </button>
        </div>
      </Modal>
    </aside>
  );
};
