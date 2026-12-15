/**
 * One-off actions carried in the address bar when the app opens:
 *   ?login_code=…   finish Google / Microsoft sign-in
 *   ?login_error=…  show why SSO failed
 *   ?invite=…       join a workspace (now, or right after sign-in)
 *   ?billing=success|cancel   back from Stripe Checkout
 *   ?project=<id>   open a project (links in e-mail reports and alerts)
 * Each parameter is removed from the URL once read.
 */
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { acceptInvite, exchangeLoginCode } from '../services/platform';
import { errorMessage } from '../services/api';
import { setAuthSession } from './auth';
import { loadWorkspaces, switchWorkspace } from './workspace';
import { openProject } from './projects';

const INVITE_KEY = 'agentbi-pending-invite';
const PROJECT_KEY = 'agentbi-pending-project';

function takeParams(): URLSearchParams {
  const url = new URL(window.location.href);
  const params = new URLSearchParams(url.search);
  const keys = ['login_code', 'login_error', 'invite', 'billing', 'project'];
  if (keys.some((k) => url.searchParams.has(k))) {
    keys.forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(null, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }
  return params;
}

/** Run actions that need a signed-in user (stored from the URL earlier if needed). */
export async function runPendingActions() {
  if (!useStore.getState().user) return;
  const invite = sessionStorage.getItem(INVITE_KEY);
  if (invite) {
    sessionStorage.removeItem(INVITE_KEY);
    try {
      const ws = await acceptInvite(invite);
      await loadWorkspaces();
      switchWorkspace(ws.id);
      toast.success(`You joined ${ws.name}`);
    } catch (err) {
      toast.error(await errorMessage(err, 'This invitation is no longer valid'));
    }
  }
  const project = sessionStorage.getItem(PROJECT_KEY);
  if (project) {
    sessionStorage.removeItem(PROJECT_KEY);
    try {
      await openProject(project, '');
    } catch {
      toast.error('This project is not available in your current workspace.');
    }
  }
}

/**
 * Read the address bar once at start-up. Call before restoring the stored sign-in:
 * invites and project links are kept until a user is signed in (setAuthSession runs them).
 */
export async function handleUrlActions(hasStoredSession: boolean) {
  const p = takeParams();
  if (p.get('invite')) sessionStorage.setItem(INVITE_KEY, p.get('invite')!);
  if (p.get('project')) sessionStorage.setItem(PROJECT_KEY, p.get('project')!);

  if (p.get('login_error')) toast.error(p.get('login_error')!);
  if (p.get('login_code')) {
    try {
      setAuthSession(await exchangeLoginCode(p.get('login_code')!));
      toast.success('Signed in');
      return;
    } catch (err) {
      toast.error(await errorMessage(err, 'Sign-in failed. Please try again.'));
    }
  }
  if (p.get('billing') === 'success') {
    toast.success('Thanks! Your plan is being activated.');
    // The Stripe webhook may land a moment after the redirect.
    setTimeout(() => loadWorkspaces().catch(() => undefined), 2500);
    useStore.getState().openSettings('billing');
  }
  if (!hasStoredSession && (sessionStorage.getItem(INVITE_KEY) || sessionStorage.getItem(PROJECT_KEY))) {
    if (sessionStorage.getItem(INVITE_KEY)) toast('Sign in or create an account to accept the invitation.');
    useStore.getState().setIsAuthModalOpen(true);
  }
}
