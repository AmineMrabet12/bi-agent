import { useEffect, useState } from 'react';
import { getProject, listProjects } from '../services/api';
import { openProjectData } from '../services/platform';
import { applySnapshot } from './importer';
import { useStore, PipelineStep } from '../store/useStore';

export interface ProjectSummary {
  id: string;
  name: string;
  updated_at: string;
  steps: PipelineStep[] | null;
  has_snapshot?: boolean;
  data_source_id?: string | null;
}

const PALETTE = ['#4f46e5', '#059669', '#d97706', '#0284c7', '#db2777', '#7c3aed', '#0d9488', '#dc2626'];

/** Stable colour for a project's avatar, derived from its id. */
export const projectColor = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
};

export const isDone = (s?: PipelineStep) => s?.status === 'completed' || s?.status === 'skipped';

/** Progress of a saved or live pipeline: done steps and a short status label. */
export function projectProgress(steps: PipelineStep[] | null | undefined, lang: string) {
  const fr = lang === 'fr';
  const list = Array.isArray(steps) ? steps : [];
  const done = list.filter(isDone).length;
  const by = (id: string) => list.find((s) => s.id === id);
  let label: string;
  let complete = false;
  if (by('report')?.status === 'completed') {
    label = fr ? 'Rapport prêt' : 'Report ready';
    complete = true;
  } else if (by('dashboard')?.status === 'completed') {
    label = fr ? 'Tableau de bord prêt' : 'Dashboard ready';
    complete = true;
  } else if (!done) {
    label = fr ? 'Aucune donnée' : 'No data yet';
  } else {
    const next = list.find((s) => !isDone(s));
    label = next ? stepLabel(next.id, lang) : fr ? 'Terminé' : 'Complete';
  }
  return { done, total: list.length || 7, label, complete };
}

const STEP_LABELS: Record<string, [string, string]> = {
  upload: ['Import', 'Import'],
  modeling: ['Modeling', 'Modélisation'],
  data_quality: ['Quality check', 'Contrôle qualité'],
  cleaning: ['Cleaning', 'Nettoyage'],
  tcd: ['Pivot tables', 'Tableaux croisés'],
  dashboard: ['Dashboard', 'Tableau de bord'],
  report: ['Report', 'Rapport'],
};
export const stepLabel = (id: string, lang: string) => (STEP_LABELS[id] || [id, id])[lang === 'fr' ? 1 : 0];

/** Saved projects of the signed-in user, refetched whenever one is saved or deleted. */
export function useProjects() {
  const user = useStore((s) => s.user);
  const version = useStore((s) => s.projectsVersion);
  const workspaceId = useStore((s) => s.workspaceId);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!user) {
      setProjects([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    listProjects()
      .then((data) => {
        if (!cancelled) setProjects(data as ProjectSummary[]);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, version, workspaceId]);

  return { projects, loading };
}

/** Load a saved project's full state and make it the current workspace. */
export async function openProject(id: string, name: string) {
  const data = await getProject(id);
  useStore.getState().restoreState(
    { ...data.state, dataSourceId: data.data_source_id || data.state?.dataSourceId || null },
    id,
    data.name || name,
  );
  // Saved projects keep a copy of their data on the server: reload it so every step works again.
  if (data.has_snapshot) {
    try {
      applySnapshot(await openProjectData(id));
    } catch {
      /* the project still opens with its saved results */
    }
  }
}

export const relativeTime = (iso: string, lang: string) => {
  const fr = lang === 'fr';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const units: [number, string, string][] = [
    [60, 'just now', "à l'instant"],
    [3600, 'min', 'min'],
    [86400, 'h', 'h'],
    [604800, 'd', 'j'],
  ];
  if (diff < 60) return fr ? units[0][2] : units[0][1];
  if (diff < 3600) return `${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} ${fr ? 'j' : 'd'}`;
  return new Date(iso).toLocaleDateString(fr ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'short' });
};
