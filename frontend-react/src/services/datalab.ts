/** Typed client for the Data Lab API (/api/lab). Auth and workspace headers come from services/api. */
import api from './api';

const enc = encodeURIComponent;

export type ProviderId = 'aws' | 'gcp' | 'azure';
export type ConnectionStatus = 'pending' | 'connected' | 'error' | 'managed';

export interface LabProvider {
  id: ProviderId;
  label: string;
  short: string;
  available: boolean;
  auth: string;
  services: string[];
  steps: string[];
  permissions: Record<string, string[]>;
}

export interface CloudConnection {
  id: string;
  provider: ProviderId;
  mode: 'byo' | 'managed';
  name: string;
  account_ref: string;
  region: string;
  status: ConnectionStatus;
  last_verified_at: string | null;
  last_error: string | null;
  last_check: { buckets: number | null; databases: number | null } | null;
  datasets: number;
  created_at: string;
}

export interface AwsSetup {
  configured: boolean;
  external_id: string;
  platform_account_id: string | null;
  stack_name: string;
  region: string;
  quick_create_url: string | null;
  template_path: string;
  outputs: Record<string, string>;
}

export interface NewAwsConnection {
  name: string;
  account_id: string;
  region: string;
  read_role_arn: string;
  deploy_role_arn: string;
}

export interface VerifyResult {
  ok: boolean;
  connection: CloudConnection;
  buckets: number | null;
  databases: number | null;
  error: string | null;
}

export const listProviders = async () =>
  (await api.get('/api/lab/providers')).data as { providers: LabProvider[]; regions: string[] };

export const awsSetup = async () => (await api.get('/api/lab/providers/aws/setup')).data as AwsSetup;

/** Download the CloudFormation template with this workspace's values filled in. */
export const downloadAwsTemplate = async () => {
  const res = await api.get('/api/lab/providers/aws/template', { responseType: 'blob' });
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'agentbi-aws-access.yaml';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const listConnections = async () => (await api.get('/api/lab/connections')).data.connections as CloudConnection[];

export const createAwsConnection = async (body: NewAwsConnection) =>
  (await api.post('/api/lab/connections', { provider: 'aws', mode: 'byo', ...body })).data as CloudConnection;

export const deleteConnection = async (id: string) => (await api.delete(`/api/lab/connections/${enc(id)}`)).data;

export const verifyConnection = async (id: string) =>
  (await api.post(`/api/lab/connections/${enc(id)}/verify`)).data as VerifyResult;
