import axios from 'axios';
import { useStore } from '../store/useStore';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 300_000,
});

/** Stable anonymous workspace id (scopes uploaded data to this browser). */
export const getClientId = (): string => {
  const KEY = 'agentbi-client-id';
  let id = localStorage.getItem(KEY);
  if (!id || !/^[A-Za-z0-9_-]{20,128}$/.test(id)) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(KEY, id);
  }
  return id;
};

api.interceptors.request.use((config) => {
  config.headers = config.headers || {};
  (config.headers as any)['X-Client-Id'] = getClientId();
  const { session, workspaceId } = useStore.getState();
  if (session?.access_token) (config.headers as any).Authorization = `Bearer ${session.access_token}`;
  if (session?.access_token && workspaceId) (config.headers as any)['X-Workspace-Id'] = workspaceId;
  return config;
});

// A stale or revoked token: sign out locally instead of failing every call.
api.interceptors.response.use(undefined, async (err) => {
  const url: string = err?.config?.url || '';
  const hadToken = !!err?.config?.headers?.Authorization;
  if (err?.response?.status === 401 && hadToken && !url.startsWith('/api/auth/') && !url.startsWith('/api/account/')) {
    const { setAuthSession } = await import('../lib/auth');
    setAuthSession(null);
    useStore.getState().setIsAuthModalOpen(true);
  }
  return Promise.reject(err);
});

/** Turn an axios error into a readable message (handles blob error bodies). */
export const errorMessage = async (err: any, fallback = 'Something went wrong'): Promise<string> => {
  const data = err?.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text());
      return parsed?.detail || fallback;
    } catch {
      return fallback;
    }
  }
  const detail = data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) return detail.map((d: any) => d?.msg).filter(Boolean).join(', ') || fallback;
  return err?.message || fallback;
};

// File upload API
export const uploadFile = async (file: File) => {
  const formData = new FormData();
  formData.append('file', file);

  const response = await api.post('/api/upload', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });

  return response.data;
};

export const generateDictionary = async (sessionId: string, tableName?: string) => {
  const response = await api.post('/api/generate-dictionary', {
    session_id: sessionId,
    table_name: tableName,
    language: useStore.getState().language,
  });
  return response.data;
};

// SQL Connection APIs
export const testSqlConnection = async (connectionData: any) => {
  const response = await api.post('/api/test-sql-connection', connectionData);
  return response.data;
};

export const listDatabases = async (connectionString: string, dbType: string) => {
  const response = await api.post('/api/list-databases', {
    connection_string: connectionString,
    db_type: dbType,
  });
  return response.data;
};

export const listTables = async (connectionString: string, database: string, dbType: string) => {
  const response = await api.post('/api/list-tables', {
    connection_string: connectionString,
    database,
    db_type: dbType,
  });
  return response.data;
};

export const getTableSchema = async (connectionString: string, database: string, tableName: string, dbType: string) => {
  const response = await api.post('/api/get-table-schema', {
    connection_string: connectionString,
    database,
    table_name: tableName,
    db_type: dbType,
  });
  return response.data;
};

export const uploadSqlTables = async (connectionData: any) => {
  const response = await api.post('/api/upload-sql', connectionData);
  return response.data;
};

// Data Modeling APIs
export const saveModel = async (
  sessionId: string,
  modelConfig: any
) => {
  const response = await api.post('/api/save-model', { session_id: sessionId, model_config: modelConfig });
  return response.data;
};

export const joinTables = async (sessionId: string, joinConfig: any[], preview: boolean = false, outputTableName: string = 'joined_table') => {
  const response = await api.post('/api/join-tables', {
    session_id: sessionId,
    join_config: joinConfig,
    preview,
    output_table_name: outputTableName,
  });
  return response.data;
};

// Data Analysis APIs
export const analyzeData = async (sessionId: string, tableName?: string, useCleanedData?: boolean, userRequest?: string, dataDictionary?: any) => {
  const response = await api.post('/api/analyze', {
    session_id: sessionId,
    table_name: tableName,
    use_cleaned_data: useCleanedData || false,
    user_request: userRequest || '',
    data_dictionary: dataDictionary,
    language: useStore.getState().language,
  });
  return response.data;
};

export const applyCleaning = async (sessionId: string, operations: any[], tableName?: string) => {
  const response = await api.post('/api/apply-cleaning', {
    session_id: sessionId,
    operations,
    table_name: tableName,
  });
  return response.data;
};

export const getDataQuality = async (sessionId: string, tableName?: string, dataDictionary?: any) => {
  const response = await api.post('/api/data-quality', {
    session_id: sessionId,
    table_name: tableName,
    data_dictionary: dataDictionary,
    language: useStore.getState().language,
  });
  return response.data;
};

export const getDataMeta = async (sessionId: string, tableName?: string) => {
  const response = await api.post('/api/data-meta', {
    session_id: sessionId,
    table_name: tableName,
  });
  return response.data;
};

export const getFullData = async (sessionId: string, tableName?: string) => {
  const response = await api.post('/api/full-data', {
    session_id: sessionId,
    table_name: tableName,
  });
  return response.data;
};

// TCD (Pivot Tables) APIs
export const suggestTcd = async (sessionId: string, tableName?: string, useCleanedData: boolean = true) => {
  const response = await api.post('/api/suggest-tcd', {
    session_id: sessionId,
    table_name: tableName,
    use_cleaned_data: useCleanedData,
    language: useStore.getState().language,
  });
  return response.data;
};

export const generateTcd = async (sessionId: string, configs: any[], tableName?: string, useCleanedData: boolean = true) => {
  const response = await api.post('/api/generate-tcd', {
    session_id: sessionId,
    table_name: tableName,
    configs,
    use_cleaned_data: useCleanedData,
    language: useStore.getState().language,
  });
  return response.data;
};

// Dashboard APIs
export const generateDashboard = async (sessionId: string, tableName?: string, dataDictionary?: any, userRequest?: string, templateId?: string | null) => {
  const response = await api.post('/api/generate-dashboard', {
    session_id: sessionId,
    table_name: tableName,
    data_dictionary: dataDictionary,
    user_request: userRequest || '',
    template_id: templateId || null,
    language: useStore.getState().language,
  });
  return response.data;
};

export const addDashboardCharts = async (
  sessionId: string,
  existingChartTitles: string[],
  tableName?: string,
  dataDictionary?: any
) => {
  const response = await api.post('/api/add-dashboard-charts', {
    session_id: sessionId,
    table_name: tableName,
    existing_chart_titles: existingChartTitles,
    data_dictionary: dataDictionary,
    language: useStore.getState().language,
  });
  return response.data;
};

export const chartAction = async (
  sessionId: string,
  chartIndex: number,
  action: 'regenerate' | 'fix' | 'verify' | 'custom',
  userRequest?: string,
  tableName?: string,
  dataDictionary?: any,
  chart?: any
) => {
  const spec = chart ? Object.fromEntries(Object.entries(chart).filter(([k]) => k !== 'data')) : undefined;
  const response = await api.post('/api/chart-action', {
    session_id: sessionId,
    table_name: tableName,
    chart_index: chartIndex,
    chart: spec,
    action,
    user_request: userRequest || '',
    data_dictionary: dataDictionary,
    language: useStore.getState().language,
  });
  return response.data;
};

export const generateReport = async (
  charts: any[],
  sessionId?: string,
  tableName?: string
) => {
  const response = await api.post('/api/generate-report', {
    charts,
    session_id: sessionId,
    table_name: tableName,
    language: useStore.getState().language,
  });
  return response.data;
};

export const autoModel = async (sessionId: string, tableNames: string[]) => {
  const response = await api.post('/api/auto-model', {
    session_id: sessionId,
    table_names: tableNames,
  });
  return response.data;
};

const stripData = (charts: any[]) =>
  charts.map((c) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'data')));

export const computeCharts = async (sessionId: string, charts: any[], tableName?: string) => {
  const response = await api.post('/api/compute-charts', {
    session_id: sessionId,
    table_name: tableName,
    charts: stripData(charts),
  });
  return response.data;
};

const download = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export const exportDashboard = async (
  target: 'powerbi' | 'quicksight',
  sessionId: string,
  charts: any[],
  title: string,
  tableName?: string,
) => {
  const response = await api.post(
    `/api/export/${target}`,
    { session_id: sessionId, table_name: tableName, title, charts: stripData(charts) },
    { responseType: 'blob' },
  );
  const cd: string = response.headers['content-disposition'] || '';
  const match = /filename="?([^";]+)"?/.exec(cd);
  download(response.data, match?.[1] || `dashboard-${target}.zip`);
};

export interface EmbedInfo {
  embed_id: string;
  url: string;
  iframe: string;
  script: string;
  allowed_origins?: string[];
  title?: string;
  theme?: 'light' | 'dark';
  views?: number;
  updated_at?: string;
  revoked?: boolean;
}

export const publishEmbed = async (body: {
  embed_id?: string;
  session_id?: string;
  table_name?: string;
  title: string;
  charts: any[];
  insights: string[];
  allowed_origins: string[];
  theme: 'light' | 'dark';
  show_insights: boolean;
  project_id?: string | null;
  filter_columns?: string[];
}): Promise<EmbedInfo & { filter_secret?: string; filter_columns?: string[] }> => {
  const response = await api.post('/api/embeds', { ...body, charts: body.session_id ? stripData(body.charts) : body.charts });
  return response.data;
};

export const listEmbeds = async (): Promise<EmbedInfo[]> => {
  const response = await api.get('/api/embeds');
  return (response.data?.embeds || []).map((e: any) => ({ ...e, embed_id: e.embed_id || e.id }));
};

export const revokeEmbed = async (embedId: string) => {
  const response = await api.delete(`/api/embeds/${encodeURIComponent(embedId)}`);
  return response.data;
};

export const getPublicEmbed = async (embedId: string, viewerToken?: string | null) => {
  const response = await api.get(`/api/embeds/${encodeURIComponent(embedId)}/public`, {
    params: viewerToken ? { t: viewerToken } : undefined,
  });
  return response.data;
};

export const getPublicConfig = async () => {
  const response = await api.get('/api/public-config');
  return response.data;
};

export const getUsage = async () => {
  const response = await api.get('/api/usage');
  return response.data;
};

// ---------------------------------------------------------------------------
// Accounts, saved projects and saved cleaning rules (stored in Postgres)
// ---------------------------------------------------------------------------
export const signUp = async (body: { email: string; password: string; phone?: string; language?: string }) =>
  (await api.post('/api/auth/signup', body)).data;

export const signIn = async (email: string, password: string) =>
  (await api.post('/api/auth/login', { email, password })).data;

export const getMe = async () => (await api.get('/api/auth/me')).data;

export const listProjects = async () => (await api.get('/api/projects')).data.projects as any[];

export const getProject = async (id: string) => (await api.get(`/api/projects/${encodeURIComponent(id)}`)).data;

export const createProject = async (
  name: string,
  state: Record<string, any>,
  extra: { session_id?: string | null; data_source_id?: string | null } = {},
) => (await api.post('/api/projects', { name, state, ...extra })).data as { id: string; name: string; has_snapshot: boolean };

export const updateProject = async (
  id: string,
  patch: { name?: string; state?: Record<string, any>; session_id?: string | null; data_source_id?: string | null; label?: string },
) => (await api.put(`/api/projects/${encodeURIComponent(id)}`, patch)).data;

export const deleteProject = async (id: string) => (await api.delete(`/api/projects/${encodeURIComponent(id)}`)).data;

export const getCleaningConfig = async (fileName: string) =>
  (await api.get('/api/cleaning-configs', { params: { file_name: fileName } })).data.cleaning_steps as any[] | null;

export const saveCleaningConfig = async (fileName: string, cleaningSteps: any[]) =>
  (await api.put('/api/cleaning-configs', { file_name: fileName, cleaning_steps: cleaningSteps })).data;

export default api;

