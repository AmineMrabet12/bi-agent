/** Public, read-only client view of a project, opened from a share link: /share/<token>. */
import React, { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Send, Sparkles } from 'lucide-react';
import { Toaster, toast } from 'react-hot-toast';
import { ChartCard } from './charts/Charts';
import { getShare, postGuestComment } from '../services/platform';
import { errorMessage } from '../services/api';
import { applyAccent } from '../lib/theme';

const NAME_KEY = 'agentbi-guest-name';

export const ShareView: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState<string>('');
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) || '');
  const [body, setBody] = useState('');
  const [chartId, setChartId] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () =>
    getShare(token)
      .then((d) => {
        setData(d);
        document.title = d.brand?.white_label ? `${d.name} · ${d.brand.name}` : d.name;
        if (d.brand?.accent) applyAccent(d.brand.accent);
        setTable((t) => t || Object.keys(d.dashboards || {})[0] || '');
      })
      .catch((err) => setError(err?.response?.status === 404 ? 'This link has expired or was turned off.' : 'This dashboard is unavailable right now.'));
  useEffect(() => { load(); }, [token]);

  const dash = data?.dashboards?.[table];
  const charts: any[] = dash?.charts || [];
  const kpis = charts.filter((c) => c.type === 'kpi');
  const visuals = charts.filter((c) => c.type !== 'kpi');
  const tables = Object.keys(data?.dashboards || {});
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    (data?.comments || []).forEach((c: any) => { if (c.chart_id) m[c.chart_id] = (m[c.chart_id] || 0) + 1; });
    return m;
  }, [data]);
  const titleOf = (id: string | null) => charts.find((c) => c.id === id)?.title;

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !body.trim()) return;
    setBusy(true);
    try {
      localStorage.setItem(NAME_KEY, name.trim());
      await postGuestComment(token, { author_name: name.trim(), body: body.trim(), chart_id: chartId || null });
      setBody('');
      toast.success('Comment sent');
      load();
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not send the comment'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-subtle">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-[1400px] items-center gap-3 px-5 py-3 md:px-8">
          {data?.brand?.logo_url && <img src={data.brand.logo_url} alt="" className="h-7 w-auto" referrerPolicy="no-referrer" />}
          <span className="text-sm font-semibold text-ink">{data?.brand?.name || ''}</span>
          {data?.refreshed_at && <span className="ml-auto text-xs text-ink-muted">Data updated {new Date(data.refreshed_at).toLocaleString()}</span>}
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-5 py-6 md:px-8 md:py-8">
        {error ? (
          <div className="py-24 text-center text-sm text-ink-muted">{error}</div>
        ) : !data ? (
          <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[280px] rounded-xl" />)}</div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="eyebrow">Dashboard</div>
                <h1 className="page-title mt-1">{data.name}</h1>
              </div>
              {tables.length > 1 && (
                <select className="input w-auto" value={table} onChange={(e) => setTable(e.target.value)} aria-label="Table">
                  {tables.map((t) => <option key={t} value={t}>{t === 'default' ? 'Overview' : t}</option>)}
                </select>
              )}
            </div>
            {!charts.length && <div className="py-16 text-center text-sm text-ink-muted">No dashboard has been published yet.</div>}
            {kpis.length > 0 && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {kpis.map((c, i) => <ChartCard key={c.id || i} chart={c} index={i} />)}
              </div>
            )}
            {visuals.length > 0 && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {visuals.map((c, i) => (
                  <div key={c.id || i} className={c.span === 2 ? 'lg:col-span-2' : ''}>
                    <ChartCard
                      chart={c}
                      index={i}
                      height={c.type === 'table' ? 320 : 280}
                      actions={data.allow_comments && counts[c.id] ? (
                        <span className="badge"><MessageSquare className="h-3 w-3" /> {counts[c.id]}</span>
                      ) : undefined}
                    />
                  </div>
                ))}
              </div>
            )}
            {dash?.insights?.length > 0 && (
              <section className="card p-6">
                <div className="mb-4 flex items-center gap-2 text-[15px] font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-accent-600" /> Key insights
                </div>
                <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
                  {dash.insights.map((t: string, i: number) => <li key={i} className="text-sm leading-relaxed text-ink-soft">{t}</li>)}
                </ul>
              </section>
            )}

            {data.allow_comments && (
              <section className="card p-6">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-ink"><MessageSquare className="h-4 w-4 text-ink-muted" /> Comments</h2>
                <div className="mt-4 space-y-3">
                  {data.comments.filter((c: any) => !c.resolved).map((c: any) => (
                    <div key={c.id} className="rounded-lg border border-zinc-200 px-3 py-2.5">
                      <div className="flex gap-2 text-xs text-ink-muted">
                        <span className="font-medium text-ink">{c.author_name}</span>
                        <span>· {new Date(c.created_at).toLocaleString()}</span>
                        {titleOf(c.chart_id) && <span className="ml-auto truncate">{titleOf(c.chart_id)}</span>}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-ink-soft">{c.body}</p>
                    </div>
                  ))}
                </div>
                <form onSubmit={post} className="mt-4 grid gap-2 md:grid-cols-[180px_1fr_200px_auto]">
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" maxLength={80} required />
                  <input className="input" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ask a question or leave a note…" maxLength={4000} required />
                  <select className="input" value={chartId} onChange={(e) => setChartId(e.target.value)} aria-label="About">
                    <option value="">Whole dashboard</option>
                    {charts.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                  <button className="btn btn-primary" disabled={busy}><Send className="h-4 w-4" /> Send</button>
                </form>
              </section>
            )}
          </div>
        )}
      </main>
      <Toaster position="bottom-right" />
    </div>
  );
};
