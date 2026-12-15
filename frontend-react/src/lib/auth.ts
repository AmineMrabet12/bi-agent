/**
 * Sign-in state. Accounts live in the app's own Postgres database (see backend/account.py);
 * the browser only keeps the signed token returned by the API, in localStorage.
 */
import { useStore } from '../store/useStore';

export interface AuthUser {
  id: string;
  email: string;
  phone: string | null;
  language: 'en' | 'fr';
  created_at: string;
}

export interface AuthSession {
  access_token: string;
  /** Unix seconds. */
  expires_at: number;
  user: AuthUser;
}

const KEY = 'agentbi-auth';

export function loadStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as AuthSession;
    if (!s?.access_token || !s.expires_at || s.expires_at * 1000 < Date.now()) {
      localStorage.removeItem(KEY);
      return null;
    }
    return s;
  } catch {
    localStorage.removeItem(KEY);
    return null;
  }
}

/** Make `session` the signed-in user (or sign out with null). */
export function setAuthSession(session: AuthSession | null) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
  const { setSession, setUser, setWorkspaces } = useStore.getState();
  setSession(session);
  setUser(session?.user ?? null);
  if (session) {
    // Load the user's workspaces, then run anything a link asked for (invite, project).
    Promise.all([import('./workspace'), import('./urlActions')]).then(([w, u]) =>
      w.loadWorkspaces().then(() => u.runPendingActions()).catch(() => {}),
    );
  } else {
    setWorkspaces([]);
  }
}

/** Sign out locally: drop the token and clear the workspace. */
export function signOut() {
  setAuthSession(null);
  useStore.getState().reset();
}
