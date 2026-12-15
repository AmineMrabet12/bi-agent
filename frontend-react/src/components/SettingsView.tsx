/**
 * Settings: workspace & branding, members, billing, live data sources, shared metrics,
 * audit log and the personal account (GDPR export / delete).
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2, CreditCard, Database, Download, History, Loader2, Plug, RefreshCw, Ruler, Trash2, User, Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Row, Empty, CopyButton } from './Drawer';
import { Modal } from './Modal';
import { errorMessage } from '../services/api';
import {
  Connector, DataSource, Metric, auditLog, billingPlans, changeRole, createDataSource, deleteAccount, deleteDataSource,
  deleteMetric, deleteWorkspace, exportAccount, inviteMember, listConnectors, listDataSources, listMembers, listMetrics,
  openBillingPortal, refreshDataSource, removeMember, revokeInvite, saveMetric, startCheckout, testDataSource,
  updateDataSource, updateWorkspace,
} from '../services/platform';
import { useStore } from '../store/useStore';
import { isOwner, loadWorkspaces, switchWorkspace, useCurrentWorkspace, canEdit } from '../lib/workspace';
import { relativeTime } from '../lib/projects';
import { signOut } from '../lib/auth';

const TABS = [
  { id: 'workspace', label: 'Workspace', icon: Building2 },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'billing', label: 'Plan & billing', icon: CreditCard },
  { id: 'sources', label: 'Data sources', icon: Database },
  { id: 'metrics', label: 'Metrics', icon: Ruler },
  { id: 'audit', label: 'Activity log', icon: History },
  { id: 'account', label: 'Your account', icon: User },
] as const;

const Section: React.FC<{ title: string; desc?: string; children: React.ReactNode; action?: React.ReactNode }> = ({ title, desc, children, action }) => (
  <section className="card p-6">
    <div className="mb-4 flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {desc && <p className="mt-1 text-sm text-ink-muted">{desc}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const fail = async (err: unknown, fallback: string) => toast.error(await errorMessage(err, fallback));
const limitText = (n: number) => (n < 0 ? 'Unlimited' : String(n));

/* ------------------------------------------------------------------------ */
const WorkspaceTab: React.FC = () => {
  const ws = useCurrentWorkspace();
  const owner = isOwner(ws);
  const [name, setName] = useState(ws?.name || '');
  const [brandName, setBrandName] = useState(ws?.brand.name || '');
  const [accent, setAccent] = useState(ws?.brand.accent || '');
  const [logo, setLogo] = useState(ws?.brand.logo_url || '');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setName(ws?.name || '');
    setBrandName(ws?.brand.name || '');
    setAccent(ws?.brand.accent || '');
    setLogo(ws?.brand.logo_url || '');
  }, [ws?.id]);
  if (!ws) return null;
  const whiteLabel = !!ws.limits?.white_label;

  const save = async (patch: Parameters<typeof updateWorkspace>[0]) => {
    try {
      await updateWorkspace(patch);
      await loadWorkspaces();
      toast.success('Saved');
    } catch (err) {
      fail(err, 'Could not save');
    }
  };

  return (
    <div className="space-y-5">
      <Section title="Workspace" desc={ws.personal ? 'Your personal workspace. Create a team workspace to collaborate.' : 'A shared workspace: projects, sources and metrics belong to the team.'}>
        <label className="label">Name</label>
        <div className="flex gap-2">
          <input className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} disabled={!owner} maxLength={120} />
          {owner && <button className="btn btn-primary" onClick={() => save({ name })} disabled={!name.trim() || name === ws.name}>Save</button>}
        </div>
        <p className="mt-3 text-xs text-ink-muted">Your role: <b className="capitalize text-ink">{ws.role}</b> · Plan: <b className="text-ink">{ws.plan_label}</b></p>
      </Section>

      <Section
        title="Client branding"
        desc="Client links, embeds, e-mail reports and PowerPoint exports use this name, colour and logo instead of ours."
        action={!whiteLabel ? <span className="badge">Agency plan</span> : undefined}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Brand name</label>
            <input className="input" value={brandName} onChange={(e) => setBrandName(e.target.value)} disabled={!owner || !whiteLabel} placeholder="Acme Analytics" />
          </div>
          <div>
            <label className="label">Accent colour</label>
            <div className="flex gap-2">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#4f46e5'} onChange={(e) => setAccent(e.target.value)} disabled={!owner || !whiteLabel} className="h-9 w-11 cursor-pointer rounded-lg border border-zinc-200" aria-label="Pick colour" />
              <input className="input flex-1 font-mono" value={accent} onChange={(e) => setAccent(e.target.value)} disabled={!owner || !whiteLabel} placeholder="#4f46e5" />
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Logo URL (https)</label>
            <input className="input" value={logo} onChange={(e) => setLogo(e.target.value)} disabled={!owner || !whiteLabel} placeholder="https://client.com/logo.png" />
          </div>
        </div>
        {owner && whiteLabel && (
          <button className="btn btn-primary mt-4" onClick={() => save({ brand_name: brandName, brand_accent: accent, brand_logo_url: logo })}>Save branding</button>
        )}
      </Section>

      {owner && !ws.personal && (
        <Section title="Delete workspace" desc="Deletes the workspace, its projects, sources, links and history. This cannot be undone.">
          <button className="btn btn-danger" onClick={() => setConfirm(true)}><Trash2 className="h-4 w-4" /> Delete workspace</button>
          <Modal isOpen={confirm} onClose={() => setConfirm(false)} title={`Delete “${ws.name}”?`} size="sm">
            <p className="text-sm text-ink-muted">All its projects, data sources, client links, alerts and history are removed for every member. This cannot be undone.</p>
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn btn-secondary" onClick={() => setConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={async () => {
                try {
                  await deleteWorkspace();
                  setConfirm(false);
                  const list = await loadWorkspaces();
                  const personal = list.find((w) => w.personal);
                  if (personal) switchWorkspace(personal.id);
                  toast.success('Workspace deleted');
                } catch (err) { fail(err, 'Could not delete'); }
              }}>Delete</button>
            </div>
          </Modal>
        </Section>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------------ */
const MembersTab: React.FC = () => {
  const ws = useCurrentWorkspace();
  const owner = isOwner(ws);
  const [data, setData] = useState<Awaited<ReturnType<typeof listMembers>> | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('editor');
  const [link, setLink] = useState<string | null>(null);
  const load = () => listMembers().then(setData).catch((e) => fail(e, 'Could not load members'));
  useEffect(() => { load(); setLink(null); }, [ws?.id]);
  if (!ws) return null;

  return (
    <div className="space-y-5">
      {ws.personal && (
        <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm text-ink-soft">
          This is your personal workspace. To work with others, create a team workspace from the workspace menu in the sidebar.
        </div>
      )}
      {owner && !ws.personal && (
        <Section title="Invite someone" desc={`Editors can build and share dashboards; viewers can only look and comment. Your plan allows ${limitText(ws.limits?.members)} members.`}>
          <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
            e.preventDefault();
            try { const r = await inviteMember(email.trim(), role); setLink(r.link); setEmail(''); load(); }
            catch (err) { fail(err, 'Could not invite'); }
          }}>
            <input className="input min-w-[220px] flex-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="colleague@company.com" required />
            <select className="input w-auto" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
              <option value="owner">Owner</option>
            </select>
            <button className="btn btn-primary">Send invite</button>
          </form>
          {link && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-xs text-emerald-800">We e-mailed the invitation. You can also send this link yourself (valid 7 days, single use):</p>
              <div className="mt-2 flex gap-2">
                <input className="input flex-1 font-mono text-xs" readOnly value={link} onFocus={(e) => e.target.select()} />
                <CopyButton text={link} />
              </div>
            </div>
          )}
        </Section>
      )}
      <Section title="Members">
        {!data ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : (
          <div className="space-y-2">
            {data.members.map((m) => (
              <Row key={m.id} title={<>{m.email}{m.you && <span className="ml-1.5 text-xs font-normal text-ink-muted">(you)</span>}</>}
                meta={`Joined ${relativeTime(m.created_at, 'en')}`}
                actions={owner && !ws.personal ? (
                  <>
                    <select className="input h-8 w-auto py-0 text-xs" value={m.role} onChange={async (e) => {
                      try { await changeRole(m.id, e.target.value); load(); if (m.you) loadWorkspaces(); } catch (err) { fail(err, 'Could not change role'); }
                    }}>
                      <option value="owner">Owner</option><option value="editor">Editor</option><option value="viewer">Viewer</option>
                    </select>
                    <button className="btn-icon h-8 w-8" aria-label={m.you ? 'Leave' : 'Remove'} title={m.you ? 'Leave workspace' : 'Remove'} onClick={async () => {
                      if (!window.confirm(m.you ? 'Leave this workspace?' : `Remove ${m.email}?`)) return;
                      try {
                        await removeMember(m.id);
                        if (m.you) { const list = await loadWorkspaces(); const p = list.find((w) => w.personal); if (p) switchWorkspace(p.id); }
                        else load();
                      } catch (err) { fail(err, 'Could not remove'); }
                    }}><Trash2 className="h-3.5 w-3.5" /></button>
                  </>
                ) : <span className="badge capitalize">{m.role}</span>}
              />
            ))}
            {data.invitations.map((i) => (
              <Row key={i.id} title={<span className="text-ink-muted">{i.email || 'Invite link'}</span>}
                meta={`Invited as ${i.role} · expires ${new Date(i.expires_at).toLocaleDateString()}`}
                actions={<button className="btn btn-ghost btn-sm" onClick={async () => { await revokeInvite(i.id); load(); }}>Revoke</button>}
              />
            ))}
          </div>
        )}
      </Section>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
const FEATURE_ROWS: [string, (p: any) => string][] = [
  ['AI requests per day', (p) => limitText(p.ai_daily)],
  ['Projects', (p) => limitText(p.projects)],
  ['Team members', (p) => limitText(p.members)],
  ['Live data sources', (p) => limitText(p.data_sources)],
  ['Automatic refresh', (p) => (p.refresh.length > 1 ? p.refresh.filter((r: string) => r !== 'manual').join(', ') : 'Manual')],
  ['Scheduled e-mail reports', (p) => (p.schedules ? limitText(p.schedules) : '–')],
  ['KPI & anomaly alerts', (p) => (p.alerts ? limitText(p.alerts) : '–')],
  ['Client links', (p) => limitText(p.share_links)],
  ['Website embeds', (p) => limitText(p.embeds)],
  ['Per-viewer embed filters', (p) => (p.filtered_embeds ? 'Yes' : '–')],
  ['White-label branding', (p) => (p.white_label ? 'Yes' : '–')],
];

const BillingTab: React.FC = () => {
  const ws = useCurrentWorkspace();
  const [data, setData] = useState<{ enabled: boolean; plans: any[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { billingPlans().then(setData).catch(() => setData({ enabled: false, plans: [] })); }, []);
  if (!ws) return null;
  const owner = isOwner(ws);
  const subscribed = ws.subscription_status && ['active', 'trialing', 'past_due'].includes(ws.subscription_status);

  const go = async (fn: () => Promise<string>, key: string) => {
    setBusy(key);
    try { window.location.href = await fn(); } catch (err) { fail(err, 'Billing is unavailable'); setBusy(null); }
  };

  return (
    <div className="space-y-5">
      <Section
        title={`Current plan: ${ws.plan_label}`}
        desc={subscribed
          ? `Subscription ${ws.subscription_status}${ws.current_period_end ? `, renews ${new Date(ws.current_period_end).toLocaleDateString()}` : ''}.`
          : 'Plans apply to the whole workspace, so everyone on the team gets the same limits.'}
        action={owner && subscribed && data?.enabled ? (
          <button className="btn btn-secondary" onClick={() => go(openBillingPortal, 'portal')} disabled={!!busy}>
            {busy === 'portal' && <Loader2 className="h-4 w-4 animate-spin" />} Manage billing
          </button>
        ) : undefined}
      >
        {ws.subscription_status === 'past_due' && (
          <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Your last payment failed. Update the card in “Manage billing” to keep your plan.</p>
        )}
        {!data ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-zinc-100 text-left">
                  <th className="py-2 pr-4 font-medium text-ink-muted" />
                  {data.plans.map((p) => (
                    <th key={p.id} className="py-2 pr-4">
                      <div className="font-semibold text-ink">{p.label} {p.id === ws.plan && <span className="badge-accent ml-1">Current</span>}</div>
                      <div className="text-xs font-normal text-ink-muted">{p.price_label}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {FEATURE_ROWS.map(([label, fn]) => (
                  <tr key={label} className="border-b border-zinc-50">
                    <td className="py-2 pr-4 text-ink-muted">{label}</td>
                    {data.plans.map((p) => <td key={p.id} className="py-2 pr-4 capitalize tabular-nums text-ink">{fn(p)}</td>)}
                  </tr>
                ))}
                <tr>
                  <td />
                  {data.plans.map((p) => (
                    <td key={p.id} className="pt-4">
                      {p.id !== 'free' && p.id !== ws.plan && owner && !subscribed && (
                        <button className="btn btn-accent btn-sm" disabled={!data.enabled || !!busy} onClick={() => go(() => startCheckout(p.id), p.id)}>
                          {busy === p.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Upgrade
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {data && !data.enabled && (
          <p className="mt-4 text-xs text-ink-muted">Online payment is not set up on this server. Contact us to change plan.</p>
        )}
        {!owner && <p className="mt-4 text-xs text-ink-muted">Only workspace owners can change the plan.</p>}
      </Section>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
const SCHEDULE_LABEL: Record<string, string> = { manual: 'Manual only', hourly: 'Every hour', daily: 'Every day', weekly: 'Every week' };

const SourceForm: React.FC<{ connectors: Connector[]; editing: DataSource | null; onDone: () => void; onCancel: () => void }> = ({
  connectors, editing, onDone, onCancel,
}) => {
  const ws = useCurrentWorkspace();
  const [kind, setKind] = useState(editing?.kind || connectors[0]?.kind || '');
  const spec = connectors.find((c) => c.kind === kind);
  const [name, setName] = useState(editing?.name || '');
  const [schedule, setSchedule] = useState(editing?.schedule || 'manual');
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [options, setOptions] = useState<Record<string, string>>(editing?.options || {});
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [preview, setPreview] = useState<{ rows: number; columns: string[] } | null>(null);
  const allowed: string[] = ws?.limits?.refresh || ['manual'];

  useEffect(() => {
    if (editing || !spec) return;
    const defaults: Record<string, string> = {};
    spec.options.forEach((o) => { if (o.default) defaults[o.key] = o.default; });
    setOptions(defaults);
    setSecrets({});
    setPreview(null);
  }, [kind]);

  const body = () => ({ kind, secrets, options });
  const test = async () => {
    setBusy('test');
    try { const r = await testDataSource(body()); setPreview(r); toast.success(`Connected: ${r.rows} rows`); }
    catch (err) { fail(err, 'Connection failed'); } finally { setBusy(null); }
  };
  const save = async () => {
    setBusy('save');
    try {
      if (editing) await updateDataSource(editing.id, { name, schedule, secrets, options });
      else await createDataSource({ name: name || spec?.label || 'Data source', kind, schedule, secrets, options });
      toast.success('Data source saved');
      onDone();
    } catch (err) { fail(err, 'Could not save'); } finally { setBusy(null); }
  };

  const groups = useMemo(() => Array.from(new Set(connectors.map((c) => c.group))), [connectors]);

  return (
    <div className="space-y-4">
      {!editing && (
        <div>
          <label className="label">Connect to</label>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {connectors.filter((c) => c.group === g).map((c) => <option key={c.kind} value={c.kind}>{c.label}</option>)}
              </optgroup>
            ))}
          </select>
          {spec?.help && <p className="mt-1.5 text-xs text-ink-muted">{spec.help}</p>}
        </div>
      )}
      <div>
        <label className="label">Name</label>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={spec?.label} maxLength={120} />
      </div>
      {spec?.secrets.map((f) => (
        <div key={f.key}>
          <label className="label">{f.label} {f.optional && <span className="font-normal text-ink-faint">(optional)</span>}</label>
          {f.multiline ? (
            <textarea className="textarea h-24 font-mono text-xs" value={secrets[f.key] || ''} onChange={(e) => setSecrets({ ...secrets, [f.key]: e.target.value })}
              placeholder={editing ? 'Stored securely. Leave empty to keep it.' : f.placeholder} autoComplete="off" spellCheck={false} />
          ) : (
            <input className="input font-mono text-xs" type="password" value={secrets[f.key] || ''} onChange={(e) => setSecrets({ ...secrets, [f.key]: e.target.value })}
              placeholder={editing ? 'Stored securely. Leave empty to keep it.' : f.placeholder} autoComplete="new-password" />
          )}
        </div>
      ))}
      {spec?.options.map((f) => (
        <div key={f.key}>
          <label className="label">{f.label} {f.optional && <span className="font-normal text-ink-faint">(optional)</span>}</label>
          {f.choices ? (
            <select className="input" value={options[f.key] || f.default || ''} onChange={(e) => setOptions({ ...options, [f.key]: e.target.value })}>
              {f.choices.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          ) : f.multiline ? (
            <textarea className="textarea h-24 font-mono text-xs" value={options[f.key] || ''} onChange={(e) => setOptions({ ...options, [f.key]: e.target.value })} placeholder={f.placeholder} />
          ) : (
            <input className="input" value={options[f.key] || ''} onChange={(e) => setOptions({ ...options, [f.key]: e.target.value })} placeholder={f.placeholder} />
          )}
        </div>
      ))}
      <div>
        <label className="label">Refresh</label>
        <select className="input" value={schedule} onChange={(e) => setSchedule(e.target.value)}>
          {['manual', 'hourly', 'daily', 'weekly'].map((s) => (
            <option key={s} value={s} disabled={!allowed.includes(s)}>{SCHEDULE_LABEL[s]}{!allowed.includes(s) ? ' (upgrade)' : ''}</option>
          ))}
        </select>
        <p className="mt-1.5 text-xs text-ink-muted">Projects built from this source update their dashboards, client links, embeds and alerts on every refresh.</p>
      </div>
      {preview && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {preview.rows.toLocaleString()} rows · {preview.columns.slice(0, 8).join(', ')}{preview.columns.length > 8 ? '…' : ''}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <button className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        {!editing && <button className="btn btn-secondary" onClick={test} disabled={!!busy}>{busy === 'test' && <Loader2 className="h-4 w-4 animate-spin" />} Test connection</button>}
        <button className="btn btn-primary" onClick={save} disabled={!!busy}>{busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />} {editing ? 'Save' : 'Connect'}</button>
      </div>
    </div>
  );
};

const SourcesTab: React.FC = () => {
  const ws = useCurrentWorkspace();
  const editable = canEdit(ws);
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [sources, setSources] = useState<DataSource[] | null>(null);
  const [form, setForm] = useState<{ editing: DataSource | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => listDataSources().then(setSources).catch((e) => fail(e, 'Could not load sources'));
  useEffect(() => { listConnectors().then(setConnectors).catch(() => undefined); load(); }, [ws?.id]);

  return (
    <div className="space-y-5">
      <Section
        title="Live data sources"
        desc="Connect a database, warehouse, Google Sheet or SaaS tool once. Projects built from it refresh on a schedule. Credentials are encrypted and never shown again."
        action={editable ? <button className="btn btn-primary" onClick={() => setForm({ editing: null })}><Plug className="h-4 w-4" /> Connect</button> : undefined}
      >
        {!sources ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : !sources.length ? (
          <Empty>No sources yet. Connect one, then pick it under “Connected sources” when you start a new project.</Empty>
        ) : (
          <div className="space-y-2">
            {sources.map((s) => (
              <Row key={s.id}
                title={<>{s.name} <span className="ml-1 text-xs font-normal text-ink-muted">{s.kind_label}</span></>}
                meta={<>
                  {SCHEDULE_LABEL[s.schedule] || s.schedule}
                  {' · '}{s.projects} project{s.projects === 1 ? '' : 's'}
                  {s.last_run_at && <> · last run {relativeTime(s.last_run_at, 'en')}{s.last_rows != null && ` (${s.last_rows.toLocaleString()} rows)`}</>}
                  {s.last_status === 'error' && <span className="block text-red-600">{s.last_error}</span>}
                </>}
                actions={editable ? <>
                  <button className="btn btn-ghost btn-sm" disabled={!!busy || !s.projects} title={s.projects ? 'Refresh now' : 'No project uses this source yet'} onClick={async () => {
                    setBusy(s.id);
                    try { const r = await refreshDataSource(s.id); toast.success(`Refreshed ${r.rows?.toLocaleString?.() ?? ''} rows into ${r.projects?.length ?? 0} project(s)`); load(); }
                    catch (err) { fail(err, 'Refresh failed'); load(); } finally { setBusy(null); }
                  }}>{busy === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setForm({ editing: s })}>Edit</button>
                  <button className="btn-icon h-8 w-8" aria-label="Delete" onClick={async () => {
                    if (!window.confirm(`Delete “${s.name}”? Projects keep their last data but stop refreshing.`)) return;
                    try { await deleteDataSource(s.id); load(); } catch (err) { fail(err, 'Could not delete'); }
                  }}><Trash2 className="h-3.5 w-3.5" /></button>
                </> : undefined}
              />
            ))}
          </div>
        )}
      </Section>
      <Modal isOpen={!!form} onClose={() => setForm(null)} title={form?.editing ? `Edit ${form.editing.name}` : 'Connect a data source'} size="md">
        {form && connectors.length > 0 && (
          <SourceForm connectors={connectors} editing={form.editing} onCancel={() => setForm(null)} onDone={() => { setForm(null); load(); }} />
        )}
      </Modal>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
const AGGS = ['sum', 'mean', 'median', 'min', 'max', 'count', 'count_distinct'];
const FORMATS = ['number', 'compact', 'currency', 'percent'];

const MetricsTab: React.FC = () => {
  const ws = useCurrentWorkspace();
  const editable = canEdit(ws);
  const [items, setItems] = useState<Metric[] | null>(null);
  const [draft, setDraft] = useState<Partial<Metric> | null>(null);
  const load = () => listMetrics().then(setItems).catch((e) => fail(e, 'Could not load metrics'));
  useEffect(() => { load(); }, [ws?.id]);

  return (
    <div className="space-y-5">
      <Section
        title="Shared metrics"
        desc="Define a business metric once (for example “Revenue = sum of amount”). Claude uses these definitions in every dashboard and answer, so numbers match across the team."
        action={editable ? <button className="btn btn-primary" onClick={() => setDraft({ agg: 'sum', value_format: 'number' })}>New metric</button> : undefined}
      >
        {!items ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : !items.length ? <Empty>No metrics yet.</Empty> : (
          <div className="space-y-2">
            {items.map((m) => (
              <Row key={m.id} title={m.name}
                meta={<>{m.agg}({m.column || '*'}){m.filters?.length ? ` where ${m.filters.map((f: any) => `${f.column} ${f.op} ${Array.isArray(f.value) ? f.value.join('|') : f.value}`).join(' and ')}` : ''}{m.description && ` · ${m.description}`}</>}
                actions={editable ? <>
                  <button className="btn btn-ghost btn-sm" onClick={() => setDraft(m)}>Edit</button>
                  <button className="btn-icon h-8 w-8" aria-label="Delete" onClick={async () => { await deleteMetric(m.id); load(); }}><Trash2 className="h-3.5 w-3.5" /></button>
                </> : undefined}
              />
            ))}
          </div>
        )}
      </Section>
      <Modal isOpen={!!draft} onClose={() => setDraft(null)} title={draft?.id ? 'Edit metric' : 'New metric'} size="sm">
        {draft && (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            try { await saveMetric(draft); setDraft(null); load(); toast.success('Metric saved'); } catch (err) { fail(err, 'Could not save'); }
          }}>
            <div><label className="label">Name</label><input className="input" value={draft.name || ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Revenue" required /></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Aggregation</label>
                <select className="input" value={draft.agg} onChange={(e) => setDraft({ ...draft, agg: e.target.value })}>{AGGS.map((a) => <option key={a}>{a}</option>)}</select></div>
              <div><label className="label">Column</label><input className="input" value={draft.column || ''} onChange={(e) => setDraft({ ...draft, column: e.target.value })} placeholder="amount" /></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Format</label>
                <select className="input" value={draft.value_format} onChange={(e) => setDraft({ ...draft, value_format: e.target.value })}>{FORMATS.map((a) => <option key={a}>{a}</option>)}</select></div>
              <div><label className="label">Currency</label><input className="input" value={draft.currency || ''} onChange={(e) => setDraft({ ...draft, currency: e.target.value.toUpperCase() })} placeholder="EUR" maxLength={8} /></div>
            </div>
            <div><label className="label">Definition / notes</label><textarea className="textarea h-20" value={draft.description || ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Paid orders only, excluding refunds." /></div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
              <button className="btn btn-primary">Save</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
const AuditTab: React.FC = () => {
  const ws = useCurrentWorkspace();
  const [rows, setRows] = useState<any[] | null>(null);
  const [more, setMore] = useState(true);
  useEffect(() => {
    if (!isOwner(ws)) return;
    auditLog().then((r) => { setRows(r); setMore(r.length === 100); }).catch((e) => fail(e, 'Could not load the log'));
  }, [ws?.id]);
  if (!isOwner(ws)) return <Section title="Activity log"><Empty>Only workspace owners can see the activity log.</Empty></Section>;
  return (
    <Section title="Activity log" desc="Who did what in this workspace: sign-ins, sharing, data sources, deletions and plan changes.">
      {!rows ? <Loader2 className="h-4 w-4 animate-spin text-ink-muted" /> : !rows.length ? <Empty>No activity yet.</Empty> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="border-b border-zinc-100 text-left text-xs text-ink-muted"><th className="py-2 pr-4 font-medium">When</th><th className="py-2 pr-4 font-medium">Who</th><th className="py-2 pr-4 font-medium">What</th><th className="py-2 font-medium">Details</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-zinc-50 align-top">
                    <td className="whitespace-nowrap py-2 pr-4 text-ink-muted" title={r.created_at}>{new Date(r.created_at).toLocaleString()}</td>
                    <td className="py-2 pr-4 text-ink">{r.user_email || 'System'}</td>
                    <td className="py-2 pr-4 font-mono text-xs text-ink">{r.action}</td>
                    <td className="py-2 text-xs text-ink-muted">{r.detail ? Object.entries(r.detail).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more && (
            <button className="btn btn-secondary btn-sm mt-3" onClick={async () => {
              const next = await auditLog(rows[rows.length - 1].id);
              setRows([...rows, ...next]);
              setMore(next.length === 100);
            }}>Load more</button>
          )}
        </>
      )}
    </Section>
  );
};

/* ------------------------------------------------------------------------ */
const AccountTab: React.FC = () => {
  const { user } = useStore();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);

  const download = async () => {
    try {
      const data = await exportAccount();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: 'my-agent-bi-data.json' });
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) { fail(err, 'Export failed'); }
  };

  return (
    <div className="space-y-5">
      <Section title="Your account" desc={`Signed in as ${user?.email || ''}.`}>
        <p className="text-sm text-ink-soft">Your files, projects and credentials stay in this service's own database and storage, in the region where it is hosted. Dashboards are designed by Claude through Anthropic's API, which receives column names, summaries and small samples, not your full files; Anthropic does not train its models on API data by default.</p>
      </Section>
      <Section title="Download your data" desc="A JSON file with your profile, memberships, projects (with their dashboards), comments and recent activity.">
        <button className="btn btn-secondary" onClick={download}><Download className="h-4 w-4" /> Download my data</button>
      </Section>
      <Section title="Delete your account" desc="Removes your account and personal workspace. In shared workspaces, your projects pass to another member. This cannot be undone.">
        <button className="btn btn-danger" onClick={() => setOpen(true)}><Trash2 className="h-4 w-4" /> Delete my account</button>
      </Section>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Delete your account?" size="sm">
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await deleteAccount(password, confirm); setOpen(false); signOut(); toast.success('Your account was deleted'); }
          catch (err) { fail(err, 'Could not delete the account'); } finally { setBusy(false); }
        }}>
          <p className="text-sm text-ink-muted">Cancel any paid subscription first. Type <b className="text-ink">DELETE</b> to confirm.</p>
          <div><label className="label">Password <span className="font-normal text-ink-faint">(not needed if you sign in with Google or Microsoft)</span></label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
          <div><label className="label">Confirmation</label><input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" /></div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
            <button className="btn btn-danger" disabled={confirm !== 'DELETE' || busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Delete account</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
export const SettingsView: React.FC = () => {
  const { settingsTab, openSettings, user, setIsAuthModalOpen } = useStore();
  const ws = useCurrentWorkspace();
  const tab = TABS.some((t) => t.id === settingsTab) ? settingsTab : 'workspace';

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="text-center">
          <p className="text-sm text-ink-muted">Sign in to manage your workspace.</p>
          <button className="btn btn-primary mt-3" onClick={() => setIsAuthModalOpen(true)}>Sign in</button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-subtle">
      <div className="mx-auto max-w-5xl px-5 py-6 md:px-8 md:py-8">
        <div className="eyebrow">{ws?.name}</div>
        <h1 className="page-title mt-1">Settings</h1>
        <div className="mt-6 flex flex-col gap-6 md:flex-row">
          <nav className="flex shrink-0 gap-1 overflow-x-auto md:w-48 md:flex-col">
            {TABS.map((t) => (
              <button key={t.id} onClick={() => openSettings(t.id)}
                className={`flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm transition-colors ${tab === t.id ? 'bg-white font-medium text-ink shadow-sm ring-1 ring-zinc-200' : 'text-ink-soft hover:bg-white/60'}`}>
                <t.icon className="h-4 w-4 text-ink-muted" /> {t.label}
              </button>
            ))}
          </nav>
          <div className="min-w-0 flex-1">
            {tab === 'workspace' && <WorkspaceTab />}
            {tab === 'members' && <MembersTab />}
            {tab === 'billing' && <BillingTab />}
            {tab === 'sources' && <SourcesTab />}
            {tab === 'metrics' && <MetricsTab />}
            {tab === 'audit' && <AuditTab />}
            {tab === 'account' && <AccountTab />}
          </div>
        </div>
      </div>
    </div>
  );
};
