import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Globe, Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from './Modal';
import { EmbedInfo, errorMessage, listEmbeds, publishEmbed, revokeEmbed } from '../services/api';
import { rotateEmbedSecret } from '../services/platform';
import { useStore } from '../store/useStore';
import { useCurrentWorkspace } from '../lib/workspace';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  sessionId: string | null;
  tableName?: string;
  defaultTitle: string;
  charts: any[];
  insights: string[];
  embedId?: string;
  onPublished: (embedId: string) => void;
  projectId?: string | null;
}

const CopyField: React.FC<{ label: string; value: string; multiline?: boolean }> = ({ label, value, multiline }) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Copy failed. Select the text and copy it manually.');
    }
  };
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="label mb-0">{label}</span>
        <button onClick={copy} className="btn btn-ghost btn-sm">
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre
        className={`overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 font-mono text-[12px] leading-relaxed text-ink-soft ${
          multiline ? 'whitespace-pre-wrap break-all' : 'whitespace-nowrap'
        }`}
      >
        {value}
      </pre>
    </div>
  );
};

export const EmbedModal: React.FC<Props> = ({
  isOpen,
  onClose,
  sessionId,
  tableName,
  defaultTitle,
  charts,
  insights,
  embedId,
  onPublished,
  projectId,
}) => {
  const ws = useCurrentWorkspace();
  const columns: string[] = useStore((st) => st.dataSummary?.columns || []);
  const agency = ws?.plan === 'agency';
  const [filterCols, setFilterCols] = useState<string[]>([]);
  const [secret, setSecret] = useState<string | null>(null);
  const [title, setTitle] = useState(defaultTitle);
  const [origins, setOrigins] = useState('');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [showInsights, setShowInsights] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<EmbedInfo | null>(null);
  const [embeds, setEmbeds] = useState<EmbedInfo[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(defaultTitle);
    setSecret(null);
    listEmbeds()
      .then((list) => {
        setEmbeds(list);
        const existing = embedId ? list.find((e) => e.embed_id === embedId && !e.revoked) : undefined;
        if (existing) {
          setResult(existing);
          setOrigins((existing.allowed_origins || []).join('\n'));
          setTheme(existing.theme || 'light');
          setFilterCols((existing as any).filter_columns || []);
          if (existing.title) setTitle(existing.title);
        } else {
          setResult(null);
        }
      })
      .catch(() => setEmbeds([]));
  }, [isOpen, embedId, defaultTitle]);

  const publish = async () => {
    setBusy(true);
    try {
      const allowed = origins
        .split(/[\s,]+/)
        .map((o) => o.trim())
        .filter(Boolean);
      const res = await publishEmbed({
        embed_id: result?.embed_id,
        session_id: sessionId || undefined,
        table_name: tableName,
        title: title.trim() || 'Dashboard',
        charts,
        insights,
        allowed_origins: allowed,
        theme,
        show_insights: showInsights,
        project_id: projectId || undefined,
        filter_columns: filterCols,
      });
      setResult(res);
      if (res.filter_secret) setSecret(res.filter_secret);
      onPublished(res.embed_id);
      toast.success(result ? 'Embedded dashboard updated' : 'Dashboard published');
      listEmbeds().then(setEmbeds).catch(() => undefined);
    } catch (err) {
      toast.error(await errorMessage(err, 'Publishing failed'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    if (!window.confirm('Revoke this embed? Websites using it will stop showing the dashboard.')) return;
    try {
      await revokeEmbed(id);
      if (result?.embed_id === id) setResult(null);
      setEmbeds((list) => list.map((e) => (e.embed_id === id ? { ...e, revoked: true } : e)));
      toast.success('Embed revoked');
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not revoke'));
    }
  };

  const active = embeds.filter((e) => !e.revoked);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Share & embed" size="lg">
      <div className="grid gap-8 md:grid-cols-[1fr_1.1fr]">
        <div className="space-y-5">
          <p className="text-sm text-ink-muted">
            Publish a read-only, live snapshot of this dashboard and embed it in your client's website with one ID.
          </p>
          <div>
            <label className="label">Title</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
          </div>
          <div>
            <label className="label">Allowed websites</label>
            <textarea
              className="textarea h-24 font-mono text-xs"
              placeholder={'https://client.com\nhttps://intranet.client.com'}
              value={origins}
              onChange={(e) => setOrigins(e.target.value)}
            />
            <p className="mt-1.5 text-xs text-ink-faint">
              Only these sites can frame the dashboard. Leave empty to allow any site.
            </p>
          </div>
          <div className="flex items-center gap-6">
            <div>
              <span className="label">Theme</span>
              <div className="inline-flex rounded-lg border border-zinc-200 p-0.5">
                {(['light', 'dark'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTheme(t)}
                    className={`rounded-md px-3 py-1 text-xs font-medium capitalize transition-colors ${
                      theme === t ? 'bg-zinc-900 text-white' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
              <input
                type="checkbox"
                checked={showInsights}
                onChange={(e) => setShowInsights(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 accent-[rgb(var(--accent-600))]"
              />
              Show AI insights
            </label>
          </div>
          <div className="rounded-xl border border-zinc-200 p-3.5">
            <div className="flex items-center justify-between">
              <span className="label mb-0">Filter per viewer</span>
              {!agency && <span className="badge">Agency plan</span>}
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Each client sees only their rows. Your portal signs a short-lived token naming the values (for example
              their region) and adds it to the iframe URL.
            </p>
            {agency && projectId ? (
              <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {columns.map((c) => {
                  const on = filterCols.includes(c);
                  return (
                    <button
                      key={c}
                      onClick={() => setFilterCols((l) => (on ? l.filter((x) => x !== c) : [...l, c].slice(0, 5)))}
                      className={`rounded-full border px-2.5 py-0.5 text-xs ${on ? 'border-accent-300 bg-accent-50 text-accent-800' : 'border-zinc-200 text-ink-soft hover:bg-zinc-50'}`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-2 text-xs text-ink-faint">
                {agency ? 'Save the project first: filtered embeds compute from its stored data.' : 'Upgrade to Agency to use per-viewer filters.'}
              </p>
            )}
          </div>
          <button className="btn btn-accent w-full" onClick={publish} disabled={busy || !charts.length}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
            {result ? 'Update published dashboard' : 'Publish & get embed ID'}
          </button>
        </div>

        <div className="space-y-5">
          {result ? (
            <>
              <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
                <div className="min-w-0">
                  <div className="eyebrow">Embed ID</div>
                  <div className="truncate font-mono text-sm font-medium text-ink">{result.embed_id}</div>
                </div>
                <a href={result.url} target="_blank" rel="noreferrer noopener" className="btn btn-secondary btn-sm">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open
                </a>
              </div>
              {secret && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-medium text-amber-900">Signing secret: copy it now, it is shown only once. Keep it on your server.</p>
                  <div className="mt-2"><CopyField label="Secret" value={secret} /></div>
                </div>
              )}
              {!!(result as any).filter_columns?.length && (
                <>
                  <CopyField
                    label="Sign a viewer token (Node.js, on your server)"
                    multiline
                    value={`import jwt from 'jsonwebtoken';\n\nconst t = jwt.sign(\n  { filters: { ${((result as any).filter_columns as string[]).map((c) => `${JSON.stringify(c)}: ['value']`).join(', ')} } },\n  process.env.EMBED_SECRET,\n  { algorithm: 'HS256', expiresIn: '1h' },\n);\nconst src = '${result.url}?t=' + t;`}
                  />
                  {!secret && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={async () => {
                        if (!window.confirm('Create a new secret? Tokens signed with the old one stop working.')) return;
                        try { setSecret(await rotateEmbedSecret(result.embed_id)); } catch (err) { toast.error(await errorMessage(err, 'Could not rotate')); }
                      }}
                    >
                      New signing secret
                    </button>
                  )}
                </>
              )}
              <CopyField label="Script snippet (auto-resizing)" value={result.script} multiline />
              <CopyField label="iframe" value={result.iframe} multiline />
              <CopyField label="Public link" value={result.url} />
            </>
          ) : (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 p-6 text-center">
              <Globe className="mb-3 h-6 w-6 text-ink-faint" />
              <p className="text-sm font-medium text-ink">Not published yet</p>
              <p className="mt-1 max-w-xs text-xs text-ink-muted">
                Publishing gives you an embed ID, an iframe and a script snippet to paste into any website.
              </p>
            </div>
          )}
        </div>
      </div>

      {active.length > 0 && (
        <div className="mt-8 border-t border-zinc-100 pt-6">
          <h3 className="mb-3 text-sm font-semibold text-ink">Your published dashboards</h3>
          <div className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
            {active.map((e) => (
              <div key={e.embed_id} className="flex items-center gap-4 px-4 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-ink">{e.title || 'Dashboard'}</div>
                  <div className="truncate font-mono text-xs text-ink-faint">{e.embed_id}</div>
                </div>
                <span className="badge tabular-nums">{e.views ?? 0} views</span>
                <a href={e.url} target="_blank" rel="noreferrer noopener" className="btn-icon" title="Open">
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button onClick={() => revoke(e.embed_id)} className="btn-icon hover:text-red-600" title="Revoke">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
};
