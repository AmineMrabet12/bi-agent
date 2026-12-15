/** Active workspace: which team's projects, sources and settings the app shows. */
import { listWorkspaces } from '../services/platform';
import { useStore, Workspace } from '../store/useStore';

/** Fetch the user's workspaces and keep the active one valid (falls back to the personal one). */
export async function loadWorkspaces(): Promise<Workspace[]> {
  const list = await listWorkspaces();
  const { workspaceId, setWorkspaces, setWorkspaceId } = useStore.getState();
  setWorkspaces(list);
  if (!list.some((w) => w.id === workspaceId)) {
    setWorkspaceId((list.find((w) => w.personal) || list[0])?.id || null);
  }
  return list;
}

/** Switch team: close the open project (it belongs to the previous workspace). */
export function switchWorkspace(id: string) {
  const s = useStore.getState();
  if (id === s.workspaceId) return;
  s.reset();
  s.setWorkspaceId(id);
  s.setCurrentView('gallery');
  s.bumpProjects();
}

export function useCurrentWorkspace(): Workspace | null {
  const { workspaces, workspaceId } = useStore();
  return workspaces.find((w) => w.id === workspaceId) || null;
}

export const canEdit = (w: Workspace | null) => !w || w.role !== 'viewer';
export const isOwner = (w: Workspace | null) => !!w && w.role === 'owner';
