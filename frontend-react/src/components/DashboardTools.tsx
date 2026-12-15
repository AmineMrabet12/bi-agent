/**
 * Tools around a dashboard: ask your data, what-if scenarios, client links and
 * scheduled e-mails, comments, and KPI alerts.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Bell, Check, Globe, Link2, Loader2, Mail, MessageSquare, Plus, Send, SlidersHorizontal, Sparkles, Trash2, X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ChartCard } from './charts/Charts';
import { Drawer, Row, Empty, CopyButton } from './Drawer';
import { errorMessage } from '../services/api';
import {
  addComment, askData, checkAlerts, createAlert, createSchedule, createShare, deleteAlert, deleteComment,
  deleteSchedule, listAlerts, listComments, listSchedules, listShares, revokeShare, sendScheduleNow,
  setCommentResolved,
} from '../services/platform';
import { useStore } from '../store/useStore';
import { relativeTime } from '../lib/projects';

const tr = (lang: string, en: string, fr: string) => (lang === 'fr' ? fr : en);
const splitEmails = (s: string) => s.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);

/** Shown when a tool needs the project to be saved first. */
const NeedsSave: React.FC<{ what: string }> = ({ what }) => {
  const { user, setIsSaveModalOpen, setIsAuthModalOpen, language } = useStore();
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
      <p className="text-sm text-ink-soft">
        {tr(language, `Save this project to use ${what}.`, `Enregistrez ce projet pour utiliser ${what}.`)}
      </p>
      <button className="btn btn-primary btn-sm mt-3" onClick={() => (user ? setIsSaveModalOpen(true) : setIsAuthModalOpen(true))}>
        {tr(language, 'Save project', 'Enregistrer le projet')}
      </button>
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Ask your data                                                             */
/* ------------------------------------------------------------------------ */
interface Turn { role: 'user' | 'assistant'; text: string; chart?: any; followUps?: string[] }

export const AskPanel: React.FC<{
  open: boolean; onClose: () => void; sessionId: string | null; tableName?: string; onAddChart: (chart: any) => void;
}> = ({ open, onClose, sessionId, tableName, onAddChart }) => {
  const { language, dataDictionary } = useStore();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, busy]);

  const ask = async (question: string) => {
    if (!sessionId || !question.trim() || busy) return;
    const history = turns.map((t) => ({ role: t.role, text: t.text }));
    setTurns((t) => [...t, { role: 'user', text: question }]);
    setQ('');
    setBusy(true);
    try {
      const res = await askData({ session_id: sessionId, table_name: tableName, question, history, language, data_dictionary: dataDictionary });
      setTurns((t) => [...t, { role: 'assistant', text: res.answer, chart: res.chart, followUps: res.follow_ups }]);
    } catch (err) {
      const text = await errorMessage(err, 'Something went wrong');
      setTurns((t) => [...t, { role: 'assistant', text }]);
    } finally {
      setBusy(false);
    }
  };

  const examples = language === 'fr'
    ? ['Quel est le total ce mois-ci ?', 'Quelles sont les 5 meilleures catégories ?', 'Prévision pour les 3 prochains mois']
    : ['What is the total this month?', 'Which are the top 5 categories?', 'Forecast the next 3 months'];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="max-w-xl"
      title={tr(language, 'Ask your data', 'Interrogez vos données')}
      subtitle={tr(language, 'Claude picks the right chart; the numbers are computed from your data.', 'Claude choisit le bon graphique ; les chiffres sont calculés sur vos données.')}
      footer={
        <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex gap-2">
          <input
            className="input flex-1"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            maxLength={1000}
            placeholder={tr(language, 'Ask a question about this data…', 'Posez une question sur ces données…')}
            disabled={!sessionId}
          />
          <button className="btn btn-accent" disabled={!q.trim() || busy || !sessionId} aria-label="Ask">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      }
    >
      {!sessionId ? (
        <Empty>{tr(language, 'Import or reload the data to ask questions.', 'Importez ou rechargez les données pour poser des questions.')}</Empty>
      ) : !turns.length ? (
        <div className="space-y-2">
          <p className="eyebrow">{tr(language, 'Try', 'Essayez')}</p>
          {examples.map((e) => (
            <button key={e} onClick={() => ask(e)} className="block w-full rounded-lg border border-zinc-200 px-3 py-2 text-left text-sm text-ink-soft hover:bg-zinc-50">
              {e}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {turns.map((t, i) =>
            t.role === 'user' ? (
              <div key={i} className="ml-10 rounded-xl bg-zinc-900 px-3.5 py-2.5 text-sm text-white">{t.text}</div>
            ) : (
              <div key={i} className="space-y-3">
                <div className="flex gap-2.5 text-sm leading-relaxed text-ink">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent-600" />
                  <p>{t.text}</p>
                </div>
                {t.chart && (
                  <div>
                    <ChartCard chart={t.chart} index={0} height={t.chart.type === 'kpi' ? undefined : 240} />
                    <button className="btn btn-secondary btn-sm mt-2" onClick={() => { onAddChart({ ...t.chart, id: `${t.chart.id}_${Date.now().toString(36)}` }); toast.success(tr(language, 'Added to the dashboard', 'Ajouté au tableau de bord')); }}>
                      <Plus className="h-3.5 w-3.5" /> {tr(language, 'Add to dashboard', 'Ajouter au tableau de bord')}
                    </button>
                  </div>
                )}
                {!!t.followUps?.length && i === turns.length - 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {t.followUps.map((f) => (
                      <button key={f} onClick={() => ask(f)} className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs text-ink-soft hover:bg-zinc-50">
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
          {busy && (
            <div className="flex items-center gap-2 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> {tr(language, 'Working it out…', 'Analyse en cours…')}
            </div>
          )}
          <div ref={end} />
        </div>
      )}
    </Drawer>
  );
};

/* ------------------------------------------------------------------------ */
/* What-if                                                                   */
/* ------------------------------------------------------------------------ */
export const ScenarioControl: React.FC<{
  columns: string[]; active: { column: string; change_pct: number } | null; busy: boolean;
  onApply: (s: { column: string; change_pct: number } | null) => void;
}> = ({ columns, active, busy, onApply }) => {
  const { language } = useStore();
  const [open, setOpen] = useState(false);
  const [column, setColumn] = useState(active?.column || columns[0] || '');
  const [pct, setPct] = useState(active?.change_pct ?? 10);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!columns.length) return null;
  return (
    <div className="relative" ref={ref}>
      <button className={`btn ${active ? 'btn-accent' : 'btn-secondary'}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SlidersHorizontal className="h-4 w-4" />}
        {tr(language, 'What-if', 'Simulation')}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-80 rounded-xl border border-zinc-200 bg-white p-4 shadow-xl animate-rise-in">
          <p className="text-sm font-medium text-ink">{tr(language, 'What if a number changed?', 'Et si un chiffre changeait ?')}</p>
          <p className="mt-0.5 text-xs text-ink-muted">{tr(language, 'Every chart is recomputed with the column scaled.', 'Chaque graphique est recalculé avec la colonne ajustée.')}</p>
          <label className="label mt-3">{tr(language, 'Column', 'Colonne')}</label>
          <select className="input" value={column} onChange={(e) => setColumn(e.target.value)}>
            {columns.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="label mt-3">{tr(language, 'Change', 'Variation')}: <span className="tabular-nums text-ink">{pct > 0 ? '+' : ''}{pct}%</span></label>
          <input type="range" min={-50} max={50} step={1} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full accent-[var(--accent-600,#4f46e5)]" />
          <div className="mt-4 flex justify-between gap-2">
            <button className="btn btn-ghost btn-sm" onClick={() => { onApply(null); setOpen(false); }} disabled={!active}>
              {tr(language, 'Reset', 'Réinitialiser')}
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => { onApply({ column, change_pct: pct }); setOpen(false); }}>
              {tr(language, 'Apply', 'Appliquer')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ------------------------------------------------------------------------ */
/* Share: client links + scheduled e-mail reports + website embed           */
/* ------------------------------------------------------------------------ */
export const SharePanel: React.FC<{ open: boolean; onClose: () => void; projectId: string | null; onEmbed: () => void }> = ({
  open, onClose, projectId, onEmbed,
}) => {
  const { language } = useStore();
  const [shares, setShares] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [newLink, setNewLink] = useState<string | null>(null);
  const [expires, setExpires] = useState<string>('30');
  const [comments, setComments] = useState(true);
  const [recipients, setRecipients] = useState('');
  const [frequency, setFrequency] = useState('weekly');
  const [hour, setHour] = useState(8);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!projectId) return;
    try {
      const [a, b] = await Promise.all([listShares(projectId), listSchedules(projectId)]);
      setShares(a);
      setSchedules(b);
    } catch { /* viewer or offline */ }
  };
  useEffect(() => { if (open) { setNewLink(null); load(); } }, [open, projectId]);

  const create = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const r = await createShare(projectId, { expires_days: expires === 'never' ? null : Number(expires), allow_comments: comments });
      setNewLink(r.url);
      load();
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not create the link'));
    } finally {
      setBusy(false);
    }
  };

  const schedule = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      await createSchedule(projectId, { recipients: splitEmails(recipients), frequency, hour, weekday: 0, language });
      setRecipients('');
      toast.success(tr(language, 'Report scheduled', 'Rapport programmé'));
      load();
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not schedule the report'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} width="max-w-lg" title={tr(language, 'Share', 'Partager')}
      subtitle={tr(language, 'Read-only links for clients, e-mailed reports, website embeds.', 'Liens en lecture seule, rapports par e-mail, intégration web.')}>
      {!projectId ? <NeedsSave what={tr(language, 'client links and e-mail reports', 'les liens clients et rapports e-mail')} /> : (
        <div className="space-y-7">
          <section>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><Link2 className="h-4 w-4 text-ink-muted" /> {tr(language, 'Client link', 'Lien client')}</h3>
            <p className="mt-1 text-xs text-ink-muted">{tr(language, 'Anyone with the link sees the dashboard (no raw data). It updates when the data refreshes.', 'Toute personne disposant du lien voit le tableau de bord (sans données brutes). Il se met à jour avec les données.')}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select className="input w-auto" value={expires} onChange={(e) => setExpires(e.target.value)} aria-label="Expiry">
                <option value="7">{tr(language, 'Expires in 7 days', 'Expire dans 7 jours')}</option>
                <option value="30">{tr(language, 'Expires in 30 days', 'Expire dans 30 jours')}</option>
                <option value="90">{tr(language, 'Expires in 90 days', 'Expire dans 90 jours')}</option>
                <option value="never">{tr(language, 'Never expires', "N'expire jamais")}</option>
              </select>
              <label className="flex items-center gap-1.5 text-sm text-ink-soft">
                <input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />
                {tr(language, 'Allow comments', 'Autoriser les commentaires')}
              </label>
              <button className="btn btn-primary btn-sm ml-auto" onClick={create} disabled={busy}>
                {tr(language, 'Create link', 'Créer le lien')}
              </button>
            </div>
            {newLink && (
              <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-xs text-emerald-800">{tr(language, 'Copy it now: for security it is shown only once.', 'Copiez-le maintenant : il ne sera plus affiché.')}</p>
                <div className="mt-2 flex gap-2">
                  <input className="input flex-1 font-mono text-xs" readOnly value={newLink} onFocus={(e) => e.target.select()} />
                  <CopyButton text={newLink} />
                </div>
              </div>
            )}
            <div className="mt-3 space-y-2">
              {shares.map((s) => (
                <Row key={s.id}
                  title={<span className="font-mono text-xs">…/share/{s.hint}…</span>}
                  meta={`${s.views} ${tr(language, 'views', 'vues')} · ${s.expires_at ? tr(language, 'expires ', 'expire ') + new Date(s.expires_at).toLocaleDateString() : tr(language, 'no expiry', 'sans expiration')}${s.allow_comments ? ' · ' + tr(language, 'comments on', 'commentaires') : ''}`}
                  actions={<button className="btn btn-ghost btn-sm text-red-600" onClick={async () => { await revokeShare(s.id); load(); }}>{tr(language, 'Revoke', 'Révoquer')}</button>}
                />
              ))}
            </div>
          </section>

          <section>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><Mail className="h-4 w-4 text-ink-muted" /> {tr(language, 'E-mail report', 'Rapport par e-mail')}</h3>
            <p className="mt-1 text-xs text-ink-muted">{tr(language, 'Headline numbers, chart takeaways and insights, sent automatically.', 'Chiffres clés, enseignements et insights, envoyés automatiquement.')}</p>
            <textarea className="textarea mt-3 h-16" value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="client@company.com, boss@company.com" />
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select className="input w-auto" value={frequency} onChange={(e) => setFrequency(e.target.value)} aria-label="Frequency">
                <option value="daily">{tr(language, 'Every day', 'Chaque jour')}</option>
                <option value="weekly">{tr(language, 'Every Monday', 'Chaque lundi')}</option>
                <option value="monthly">{tr(language, '1st of the month', 'Le 1er du mois')}</option>
              </select>
              <select className="input w-auto" value={hour} onChange={(e) => setHour(Number(e.target.value))} aria-label="Hour">
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00 UTC</option>)}
              </select>
              <button className="btn btn-primary btn-sm ml-auto" onClick={schedule} disabled={busy || !splitEmails(recipients).length}>
                {tr(language, 'Schedule', 'Programmer')}
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {schedules.map((s) => (
                <Row key={s.id} title={s.recipients.join(', ')}
                  meta={`${s.frequency} · ${tr(language, 'next', 'prochain')} ${new Date(s.next_run_at).toLocaleString()}`}
                  actions={<>
                    <button className="btn btn-ghost btn-sm" onClick={async () => { await sendScheduleNow(s.id); toast.success(tr(language, 'Sent', 'Envoyé')); }}>{tr(language, 'Send now', 'Envoyer')}</button>
                    <button className="btn-icon h-7 w-7" aria-label="Delete" onClick={async () => { await deleteSchedule(s.id); load(); }}><Trash2 className="h-3.5 w-3.5" /></button>
                  </>}
                />
              ))}
            </div>
          </section>

          <section>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><Globe className="h-4 w-4 text-ink-muted" /> {tr(language, 'Embed on a website', 'Intégrer sur un site')}</h3>
            <p className="mt-1 text-xs text-ink-muted">{tr(language, 'An iframe for your site or your client portal, optionally filtered per viewer.', 'Un iframe pour votre site ou portail client, filtrable par visiteur.')}</p>
            <button className="btn btn-secondary btn-sm mt-3" onClick={() => { onClose(); onEmbed(); }}>{tr(language, 'Set up embed', "Configurer l'intégration")}</button>
          </section>
        </div>
      )}
    </Drawer>
  );
};

/* ------------------------------------------------------------------------ */
/* Comments                                                                  */
/* ------------------------------------------------------------------------ */
export const CommentsPanel: React.FC<{ open: boolean; onClose: () => void; projectId: string | null; charts: any[] }> = ({
  open, onClose, projectId, charts,
}) => {
  const { language } = useStore();
  const [items, setItems] = useState<any[]>([]);
  const [body, setBody] = useState('');
  const [chartId, setChartId] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const load = async () => projectId && setItems(await listComments(projectId).catch(() => []));
  useEffect(() => { if (open) load(); }, [open, projectId]);
  const title = (id: string | null) => charts.find((c) => c.id === id)?.title || tr(language, 'Whole dashboard', 'Tout le tableau de bord');
  const visible = items.filter((c) => showResolved || !c.resolved);

  return (
    <Drawer open={open} onClose={onClose} title={tr(language, 'Comments', 'Commentaires')}
      subtitle={tr(language, 'Discuss charts with your team and clients.', "Échangez sur les graphiques avec l'équipe et les clients.")}
      footer={projectId ? (
        <form className="space-y-2" onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim()) return;
          try { await addComment(projectId, body.trim(), chartId || null); setBody(''); load(); }
          catch (err) { toast.error(await errorMessage(err, 'Could not post')); }
        }}>
          <select className="input" value={chartId} onChange={(e) => setChartId(e.target.value)} aria-label="About">
            <option value="">{tr(language, 'About the whole dashboard', 'Sur tout le tableau de bord')}</option>
            {charts.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <div className="flex gap-2">
            <input className="input flex-1" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} placeholder={tr(language, 'Write a comment…', 'Écrire un commentaire…')} />
            <button className="btn btn-primary" disabled={!body.trim()} aria-label="Post"><Send className="h-4 w-4" /></button>
          </div>
        </form>
      ) : undefined}>
      {!projectId ? <NeedsSave what={tr(language, 'comments', 'les commentaires')} /> : (
        <>
          <label className="mb-3 flex items-center gap-1.5 text-xs text-ink-muted">
            <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> {tr(language, 'Show resolved', 'Afficher les résolus')}
          </label>
          {!visible.length ? <Empty>{tr(language, 'No comments yet.', 'Aucun commentaire.')}</Empty> : (
            <div className="space-y-3">
              {visible.map((c) => (
                <div key={c.id} className={`rounded-lg border px-3 py-2.5 ${c.resolved ? 'border-zinc-100 opacity-60' : 'border-zinc-200'}`}>
                  <div className="flex items-center gap-2 text-xs text-ink-muted">
                    <span className="font-medium text-ink">{c.author}</span>
                    <span>· {relativeTime(c.created_at, language)}</span>
                    <span className="ml-auto truncate">{title(c.chart_id)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-ink-soft">{c.body}</p>
                  <div className="mt-1.5 flex gap-1">
                    <button className="btn btn-ghost btn-sm h-7 px-2 text-xs" onClick={async () => { await setCommentResolved(c.id, !c.resolved); load(); }}>
                      <Check className="h-3.5 w-3.5" /> {c.resolved ? tr(language, 'Reopen', 'Rouvrir') : tr(language, 'Resolve', 'Résoudre')}
                    </button>
                    {c.mine && (
                      <button className="btn btn-ghost btn-sm h-7 px-2 text-xs text-red-600" onClick={async () => { await deleteComment(c.id); load(); }}>
                        <X className="h-3.5 w-3.5" /> {tr(language, 'Delete', 'Supprimer')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Drawer>
  );
};

/* ------------------------------------------------------------------------ */
/* Alerts                                                                    */
/* ------------------------------------------------------------------------ */
const CONDITIONS: Record<string, [string, string]> = {
  above: ['goes above', 'dépasse'],
  below: ['drops below', 'passe sous'],
  change_pct: ['changes by more than (%)', 'varie de plus de (%)'],
  anomaly: ['looks unusual (anomaly)', 'est inhabituel (anomalie)'],
};

export const AlertsPanel: React.FC<{ open: boolean; onClose: () => void; projectId: string | null; charts: any[] }> = ({
  open, onClose, projectId, charts,
}) => {
  const { language, user } = useStore();
  const watchable = charts.filter((c) => c.type === 'kpi' || ['line', 'area', 'bar'].includes(c.type));
  const [items, setItems] = useState<any[]>([]);
  const [chartId, setChartId] = useState('');
  const [condition, setCondition] = useState('below');
  const [threshold, setThreshold] = useState('');
  const [recipients, setRecipients] = useState(user?.email || '');
  const [busy, setBusy] = useState(false);
  const load = async () => projectId && setItems(await listAlerts(projectId).catch(() => []));
  useEffect(() => { if (open) { load(); setChartId((id) => id || watchable[0]?.id || ''); } }, [open, projectId]);
  const chartTitle = (id: string) => charts.find((c) => c.id === id)?.title || id;

  const create = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      await createAlert(projectId, {
        chart_id: chartId, condition, recipients: splitEmails(recipients),
        threshold: condition === 'anomaly' ? null : Number(threshold),
        name: `${chartTitle(chartId)} ${CONDITIONS[condition][language === 'fr' ? 1 : 0].replace(' (%)', '').replace(' (anomaly)', '')}${condition === 'anomaly' ? '' : ' ' + threshold + (condition === 'change_pct' ? '%' : '')}`,
      });
      setThreshold('');
      toast.success(tr(language, 'Alert created', 'Alerte créée'));
      load();
    } catch (err) {
      toast.error(await errorMessage(err, 'Could not create the alert'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title={tr(language, 'Alerts', 'Alertes')}
      subtitle={tr(language, 'Checked after every data refresh; at most one e-mail a day per alert.', 'Vérifiées à chaque actualisation ; au plus un e-mail par jour et par alerte.')}>
      {!projectId ? <NeedsSave what={tr(language, 'alerts', 'les alertes')} /> : (
        <div className="space-y-6">
          <section className="space-y-2 rounded-xl border border-zinc-200 p-3.5">
            <label className="label">{tr(language, 'When', 'Quand')}</label>
            <select className="input" value={chartId} onChange={(e) => setChartId(e.target.value)}>
              {watchable.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <div className="flex gap-2">
              <select className="input flex-1" value={condition} onChange={(e) => setCondition(e.target.value)}>
                {Object.entries(CONDITIONS).map(([k, v]) => <option key={k} value={k}>{v[language === 'fr' ? 1 : 0]}</option>)}
              </select>
              {condition !== 'anomaly' && (
                <input className="input w-28" type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="0" aria-label="Threshold" />
              )}
            </div>
            <label className="label">{tr(language, 'E-mail', 'E-mail')}</label>
            <input className="input" value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="you@company.com" />
            <button className="btn btn-primary btn-sm w-full justify-center" onClick={create}
              disabled={busy || !chartId || (condition !== 'anomaly' && threshold === '') || !splitEmails(recipients).length}>
              <Bell className="h-3.5 w-3.5" /> {tr(language, 'Create alert', "Créer l'alerte")}
            </button>
          </section>
          {!items.length ? <Empty>{tr(language, 'No alerts yet.', 'Aucune alerte.')}</Empty> : (
            <div className="space-y-2">
              {items.map((a) => (
                <Row key={a.id} title={a.name}
                  meta={`${tr(language, 'Last value', 'Dernière valeur')}: ${a.last_value ?? '–'}${a.last_triggered_at ? ' · ' + tr(language, 'triggered ', 'déclenchée ') + relativeTime(a.last_triggered_at, language) : ''}`}
                  actions={<button className="btn-icon h-7 w-7" aria-label="Delete" onClick={async () => { await deleteAlert(a.id); load(); }}><Trash2 className="h-3.5 w-3.5" /></button>}
                />
              ))}
              <button className="btn btn-secondary btn-sm" onClick={async () => {
                const res = await checkAlerts(projectId);
                const hits = res.filter((r) => r.triggered).length;
                toast.success(hits ? tr(language, `${hits} alert(s) triggered, e-mail sent`, `${hits} alerte(s) déclenchée(s), e-mail envoyé`) : tr(language, 'All clear', 'Rien à signaler'));
                load();
              }}>{tr(language, 'Check now', 'Vérifier maintenant')}</button>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
};

export const ToolIcons = { Sparkles, MessageSquare, Bell };
