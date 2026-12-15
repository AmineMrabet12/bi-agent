/**
 * API calls for the platform features: workspaces and members, billing, live data
 * sources, sharing and comments, metrics, AI questions, templates, reports, alerts,
 * PowerPoint, version history, sign-in with Google/Microsoft and account privacy.
 */
import api from './api';
import type { Workspace } from '../store/useStore';

const enc = encodeURIComponent;

// ---- workspaces -------------------------------------------------------------
export const listWorkspaces = async () => (await api.get('/api/workspaces')).data.workspaces as Workspace[];
export const createWorkspace = async (name: string) => (await api.post('/api/workspaces', { name })).data as Workspace;
export const updateWorkspace = async (patch: Partial<{ name: string; brand_name: string; brand_accent: string; brand_logo_url: string }>) =>
  (await api.put('/api/workspaces/current', patch)).data as Workspace;
export const deleteWorkspace = async () => (await api.delete('/api/workspaces/current')).data;
export const listMembers = async () => (await api.get('/api/workspaces/current/members')).data as {
  members: { id: string; email: string; role: string; created_at: string; you: boolean }[];
  invitations: { id: string; email: string | null; role: string; expires_at: string }[];
};
export const inviteMember = async (email: string, role: string) =>
  (await api.post('/api/workspaces/current/invitations', { email: email || null, role })).data as { link: string; expires_in_days: number };
export const revokeInvite = async (id: string) => (await api.delete(`/api/workspaces/current/invitations/${enc(id)}`)).data;
export const changeRole = async (userId: string, role: string) => (await api.put(`/api/workspaces/current/members/${enc(userId)}`, { role })).data;
export const removeMember = async (userId: string) => (await api.delete(`/api/workspaces/current/members/${enc(userId)}`)).data;
export const acceptInvite = async (token: string) => (await api.post('/api/invitations/accept', { token })).data as Workspace;
export const auditLog = async (before?: number) =>
  (await api.get('/api/workspaces/current/audit', { params: { limit: 100, before } })).data.entries as any[];

// ---- billing ----------------------------------------------------------------
export const billingPlans = async () => (await api.get('/api/billing/plans')).data as { enabled: boolean; plans: any[] };
export const startCheckout = async (plan: 'pro' | 'agency') => (await api.post('/api/billing/checkout', { plan })).data.url as string;
export const openBillingPortal = async () => (await api.post('/api/billing/portal')).data.url as string;

// ---- live data sources --------------------------------------------------------
export interface ConnectorField { key: string; label: string; placeholder?: string; multiline?: boolean; optional?: boolean; choices?: string[]; default?: string }
export interface Connector { kind: string; label: string; group: string; help: string; secrets: ConnectorField[]; options: ConnectorField[] }
export interface DataSource {
  id: string; name: string; kind: string; kind_label: string; options: Record<string, string>; schedule: string;
  secret_fields: string[]; last_run_at: string | null; next_run_at: string | null; last_status: string | null;
  last_error: string | null; last_rows: number | null; projects: number;
}
export const listConnectors = async () => (await api.get('/api/connectors')).data.connectors as Connector[];
export const listDataSources = async () => (await api.get('/api/data-sources')).data.data_sources as DataSource[];
export const testDataSource = async (body: { kind: string; secrets: Record<string, string>; options: Record<string, string> }) =>
  (await api.post('/api/data-sources/test', body)).data as { rows: number; columns: string[]; sample: any[] };
export const createDataSource = async (body: { name: string; kind: string; schedule: string; secrets: Record<string, string>; options: Record<string, string> }) =>
  (await api.post('/api/data-sources', body)).data as DataSource;
export const updateDataSource = async (id: string, patch: Partial<{ name: string; schedule: string; secrets: Record<string, string>; options: Record<string, string> }>) =>
  (await api.put(`/api/data-sources/${enc(id)}`, patch)).data as DataSource;
export const deleteDataSource = async (id: string) => (await api.delete(`/api/data-sources/${enc(id)}`)).data;
export const loadDataSource = async (id: string) => (await api.post(`/api/data-sources/${enc(id)}/load`)).data;
export const refreshDataSource = async (id: string) => (await api.post(`/api/data-sources/${enc(id)}/refresh`)).data;
export const refreshProject = async (id: string) => (await api.post(`/api/projects/${enc(id)}/refresh`)).data as { rows: number; state: any };
export const openProjectData = async (id: string) => (await api.post(`/api/projects/${enc(id)}/session`)).data;

// ---- history ------------------------------------------------------------------
export const listVersions = async (projectId: string) => (await api.get(`/api/projects/${enc(projectId)}/versions`)).data.versions as any[];
export const restoreVersion = async (projectId: string, versionId: string) =>
  (await api.post(`/api/projects/${enc(projectId)}/versions/${enc(versionId)}/restore`)).data as { state: any; name: string };

// ---- sharing and comments -------------------------------------------------------
export const createShare = async (projectId: string, body: { expires_days?: number | null; allow_comments: boolean }) =>
  (await api.post(`/api/projects/${enc(projectId)}/shares`, body)).data as { id: string; url: string };
export const listShares = async (projectId: string) => (await api.get(`/api/projects/${enc(projectId)}/shares`)).data.shares as any[];
export const revokeShare = async (id: string) => (await api.delete(`/api/shares/${enc(id)}`)).data;
export const getShare = async (token: string) => (await api.get(`/api/share/${enc(token)}`)).data;
export const postGuestComment = async (token: string, body: { author_name: string; body: string; chart_id?: string | null }) =>
  (await api.post(`/api/share/${enc(token)}/comments`, body)).data;
export const listComments = async (projectId: string) => (await api.get(`/api/projects/${enc(projectId)}/comments`)).data.comments as any[];
export const addComment = async (projectId: string, body: string, chartId?: string | null) =>
  (await api.post(`/api/projects/${enc(projectId)}/comments`, { body, chart_id: chartId || null })).data;
export const setCommentResolved = async (id: string, resolved: boolean) => (await api.put(`/api/comments/${enc(id)}`, { resolved })).data;
export const deleteComment = async (id: string) => (await api.delete(`/api/comments/${enc(id)}`)).data;
export const rotateEmbedSecret = async (embedId: string) => (await api.post(`/api/embeds/${enc(embedId)}/filter-secret`)).data.filter_secret as string;

// ---- metrics ----------------------------------------------------------------------
export interface Metric { id: string; name: string; description: string; column: string; agg: string; filters: any[]; value_format: string; currency: string | null }
export const listMetrics = async () => (await api.get('/api/metrics')).data.metrics as Metric[];
export const saveMetric = async (m: Partial<Metric>) =>
  m.id ? (await api.put(`/api/metrics/${enc(m.id)}`, m)).data : (await api.post('/api/metrics', m)).data;
export const deleteMetric = async (id: string) => (await api.delete(`/api/metrics/${enc(id)}`)).data;

// ---- AI: ask your data, templates, what-if ---------------------------------------------
export const askData = async (body: { session_id: string; table_name?: string | null; question: string; history: { role: string; text: string }[]; language: string; data_dictionary?: any }) =>
  (await api.post('/api/ask', body)).data as { answer: string; chart: any | null; follow_ups: string[] };
export const listTemplates = async () => (await api.get('/api/templates')).data.templates as any[];
export const loadTemplateSample = async (id: string) => (await api.post(`/api/templates/${enc(id)}/sample`)).data;
export const computeScenario = async (sessionId: string, charts: any[], scenario: { column: string; change_pct: number } | null, tableName?: string | null) =>
  (await api.post('/api/compute-charts', {
    session_id: sessionId, table_name: tableName, scenario,
    charts: charts.map(({ data, ...spec }: any) => spec),
  })).data as { charts: any[]; warnings: string[] };

// ---- reports, alerts, PowerPoint ----------------------------------------------------------
export const listSchedules = async (projectId: string) => (await api.get(`/api/projects/${enc(projectId)}/schedules`)).data.schedules as any[];
export const createSchedule = async (projectId: string, body: any) => (await api.post(`/api/projects/${enc(projectId)}/schedules`, body)).data;
export const deleteSchedule = async (id: string) => (await api.delete(`/api/schedules/${enc(id)}`)).data;
export const sendScheduleNow = async (id: string) => (await api.post(`/api/schedules/${enc(id)}/send`)).data;
export const listAlerts = async (projectId: string) => (await api.get(`/api/projects/${enc(projectId)}/alerts`)).data.alerts as any[];
export const createAlert = async (projectId: string, body: any) => (await api.post(`/api/projects/${enc(projectId)}/alerts`, body)).data;
export const deleteAlert = async (id: string) => (await api.delete(`/api/alerts/${enc(id)}`)).data;
export const checkAlerts = async (projectId: string) => (await api.post(`/api/projects/${enc(projectId)}/alerts/check`)).data.results as any[];
export const exportPptx = async (body: { session_id?: string | null; table_name?: string | null; title: string; charts: any[]; insights: string[] }) => {
  const res = await api.post('/api/export/pptx', {
    ...body, charts: body.session_id ? body.charts.map(({ data, ...spec }: any) => spec) : body.charts,
  }, { responseType: 'blob' });
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${body.title.replace(/[^\w\- ]+/g, '').trim() || 'dashboard'}.pptx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

// ---- sign-in providers and account privacy ----------------------------------------------
export const oauthProviders = async () => (await api.get('/api/auth/oauth/providers')).data.providers as { id: string; label: string }[];
export const exchangeLoginCode = async (code: string) => (await api.post('/api/auth/oauth/exchange', { code })).data;
export const exportAccount = async () => (await api.get('/api/account/export')).data;
export const deleteAccount = async (password: string, confirm: string) => (await api.post('/api/account/delete', { password, confirm })).data;
