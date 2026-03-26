import axios from 'axios';
import { useStore } from '../store/useStore';

const API_BASE_URL = import.meta.env.VITE_API_URL || '';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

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
export const generateDashboard = async (sessionId: string, tableName?: string, dataDictionary?: any, userRequest?: string) => {
  const response = await api.post('/api/generate-dashboard', {
    session_id: sessionId,
    table_name: tableName,
    data_dictionary: dataDictionary,
    user_request: userRequest || '',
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
  dataDictionary?: any
) => {
  const response = await api.post('/api/chart-action', {
    session_id: sessionId,
    table_name: tableName,
    chart_index: chartIndex,
    action,
    user_request: userRequest || '',
    data_dictionary: dataDictionary,
    language: useStore.getState().language,
  });
  return response.data;
};

export const generateReport = async (
  charts: { title: string; type: string }[],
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

export default api;

