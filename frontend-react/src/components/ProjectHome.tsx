import React from 'react';
import {
  AlertCircle, ArrowRight, BarChart3, Check, Database, FileText, Loader2, Lock, Save, Share2, Upload, Zap,
} from 'lucide-react';
import { useStore } from '../store/useStore';
import { isDone } from '../lib/projects';
import { HistoryButton, LiveDataBar } from './ProjectExtras';

type Lang = 'en' | 'fr';
const tr = <T,>(lang: Lang, en: T, fr: T) => (lang === 'fr' ? fr : en);

const STEP_NAMES: Record<string, [string, string]> = {
  upload: ['Import data', 'Importer les données'],
  modeling: ['Model tables', 'Modéliser les tables'],
  data_quality: ['Check quality', 'Contrôler la qualité'],
  cleaning: ['Clean data', 'Nettoyer les données'],
  tcd: ['Pivot tables', 'Tableaux croisés'],
  dashboard: ['Dashboard', 'Tableau de bord'],
  report: ['Executive report', 'Rapport de synthèse'],
};

const HERO: Record<string, { en: [string, string, string]; fr: [string, string, string] }> = {
  upload: {
    en: ['Import your data', 'Upload a CSV or Excel file, or connect PostgreSQL, MySQL or SQL Server.', 'Import data'],
    fr: ['Importez vos données', 'Importez un fichier CSV ou Excel, ou connectez PostgreSQL, MySQL ou SQL Server.', 'Importer'],
  },
  modeling: {
    en: ['Model your tables', 'You imported several tables. Claude proposes how they relate, then joins them.', 'Open modeling'],
    fr: ['Modélisez vos tables', 'Vous avez importé plusieurs tables. Claude propose leurs relations, puis les joint.', 'Ouvrir la modélisation'],
  },
  data_quality: {
    en: ['Check data quality', 'Claude profiles every column for missing values, duplicates and outliers.', 'Check quality'],
    fr: ['Contrôlez la qualité', 'Claude analyse chaque colonne : valeurs manquantes, doublons et valeurs aberrantes.', 'Contrôler la qualité'],
  },
  cleaning: {
    en: ['Clean your data', "Review Claude's suggested fixes. Nothing changes until you apply them.", 'Review fixes'],
    fr: ['Nettoyez vos données', 'Passez en revue les corrections proposées. Rien ne change avant votre validation.', 'Voir les corrections'],
  },
  tcd: {
    en: ['Pick your pivot tables', 'Claude suggests summaries of your data to power the dashboard.', 'Review pivots'],
    fr: ['Choisissez vos tableaux croisés', 'Claude propose des synthèses de vos données pour alimenter le tableau de bord.', 'Voir les tableaux'],
  },
  dashboard: {
    en: ['Generate your dashboard', 'Claude designs KPIs and charts from your data. Every number is computed, never invented.', 'Open dashboard'],
    fr: ['Générez votre tableau de bord', 'Claude conçoit KPI et graphiques à partir de vos données. Chaque chiffre est calculé.', 'Ouvrir le tableau de bord'],
  },
  report: {
    en: ['Write the executive report', 'Turn the dashboard into a short report you can print or share.', 'Open report'],
    fr: ['Rédigez le rapport', 'Transformez le tableau de bord en rapport court, à imprimer ou partager.', 'Ouvrir le rapport'],
  },
};

const SKIPPABLE = new Set(['data_quality', 'cleaning', 'tcd']);

/** Same unlocking rules as before, made explicit: returns null when the step can be opened. */
export function lockReason(steps: { id: string; status: string }[], i: number, lang: Lang): string | null {
  if (i === 0) return null;
  const name = (id: string) => STEP_NAMES[id][lang === 'fr' ? 1 : 0].toLowerCase();
  if (!isDone(steps[0] as any)) return tr(lang, 'Unlocks after you import data', "Disponible après l'import");
  if (steps[i].status === 'skipped' && (i === 1 || i >= 5)) return tr(lang, 'Not needed for this project', 'Inutile pour ce projet');
  const prev = steps[i - 1];
  const prevOk =
    isDone(prev as any) ||
    (i === 4 && steps[3].status === 'pending') ||
    (i === 5 && (steps[4].status === 'pending' || steps[3].status === 'pending'));
  if (prevOk) return null;
  return tr(lang, `Unlocks after ${name(prev.id)}`, `Disponible après : ${name(prev.id)}`);
}

const Marker: React.FC<{ status: string; n: number; locked: boolean; current: boolean }> = ({ status, n, locked, current }) => {
  if (status === 'completed')
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500">
        <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} />
      </span>
    );
  if (status === 'skipped')
    return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-100 text-xs font-semibold text-ink-faint">–</span>;
  if (status === 'in_progress')
    return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-50"><Loader2 className="h-3.5 w-3.5 animate-spin text-accent-600" /></span>;
  if (status === 'error')
    return <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-50"><AlertCircle className="h-3.5 w-3.5 text-red-600" /></span>;
  return (
    <span
      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
        current ? 'bg-accent-600 text-white' : locked ? 'border border-zinc-200 text-ink-faint' : 'border border-zinc-300 text-ink-muted'
      }`}
    >
      {n}
    </span>
  );
};

const Stat: React.FC<{ label: string; value: string; tone?: string }> = ({ label, value, tone }) => (
  <div className="min-w-0 flex-1 rounded-lg bg-zinc-50 px-3 py-2.5">
    <div className="text-[11px] text-ink-muted">{label}</div>
    <div className={`truncate text-lg font-semibold tabular-nums ${tone || 'text-ink'}`}>{value}</div>
  </div>
);

export const ProjectHome: React.FC<{ onRunAll: () => void }> = ({ onRunAll }) => {
  const s = useStore();
  const {
    steps, language, setCurrentStep, updateStepStatus, dataSummary, tablesData, isMultiTable, tableNames, selectedTable,
    dataQualityResults, appliedCleaningOperations, generatedTcds, dashboards, dashboard, currentProjectName,
    currentProjectId, user, setIsSaveModalOpen, setIsAuthModalOpen, sampleData, hasSeenAgentPowerIntro,
  } = s;
  const lang: Lang = language === 'fr' ? 'fr' : 'en';
  const hasData = isDone(steps[0]);
  const activeTable = isMultiTable ? selectedTable || tableNames[0] : tableNames[0];

  // ---- derived facts shown in the checklist and snapshot
  const summary = isMultiTable && activeTable && tablesData?.[activeTable]?.summary ? tablesData[activeTable].summary : dataSummary;
  const [rows, cols] = (summary?.shape || [0, 0]).map((n: any) => Number(n) || 0);
  const qKey = activeTable || 'default';
  const quality = dataQualityResults?.[qKey] || Object.values(dataQualityResults || {})[0];
  const scoreVals = Object.values(quality?.scores || {}).map(Number).filter((n) => !Number.isNaN(n));
  const score = scoreVals.length ? Math.round(scoreVals.reduce((a, b) => a + b, 0) / scoreVals.length) : null;
  const fixes = Object.values(appliedCleaningOperations || {}).reduce((n: number, ops: any) => n + (Array.isArray(ops) ? ops.length : 0), 0);
  const dash = (activeTable && dashboards?.[activeTable]) || dashboard || Object.values(dashboards || {})[0];
  const chartCount = Array.isArray(dash?.charts) ? dash.charts.length : 0;
  const missing = Object.values(summary?.missing_values || {}).reduce((a: number, v: any) => a + (Number(v) || 0), 0);

  const doneSub: Record<string, string> = {
    upload: isMultiTable
      ? tr(lang, `${tableNames.length} tables`, `${tableNames.length} tables`)
      : rows ? tr(lang, `${rows.toLocaleString()} rows · ${cols} columns`, `${rows.toLocaleString('fr-FR')} lignes · ${cols} colonnes`) : tr(lang, 'Imported', 'Importé'),
    modeling: tr(lang, `${tableNames.length} tables linked`, `${tableNames.length} tables liées`),
    data_quality: score != null ? tr(lang, `Score ${score} / 100`, `Score ${score} / 100`) : tr(lang, 'Checked', 'Contrôlé'),
    cleaning: fixes ? tr(lang, `${fixes} fixes applied`, `${fixes} corrections appliquées`) : tr(lang, 'Cleaned', 'Nettoyé'),
    tcd: generatedTcds?.length ? tr(lang, `${generatedTcds.length} pivot tables`, `${generatedTcds.length} tableaux croisés`) : tr(lang, 'Done', 'Terminé'),
    dashboard: chartCount ? tr(lang, `${chartCount} charts`, `${chartCount} graphiques`) : tr(lang, 'Ready', 'Prêt'),
    report: tr(lang, 'Ready to print or share', 'Prêt à imprimer ou partager'),
  };

  const nextIndex = steps.findIndex((st) => !isDone(st));
  const allDone = nextIndex === -1 || (steps[5].status === 'completed' && steps[6].status === 'completed');
  const next = allDone ? null : steps[nextIndex];
  const doneCount = steps.filter(isDone).length;
  const restoredWithoutData = !!currentProjectId && hasData && !sampleData && !tablesData;

  const openStep = (i: number) => {
    if (lockReason(steps, i, lang)) return;
    setCurrentStep(i);
  };

  const title = currentProjectName || tr(lang, 'Untitled project', 'Projet sans titre');
  const meta = hasData
    ? [activeTable, rows ? tr(lang, `${rows.toLocaleString()} rows`, `${rows.toLocaleString('fr-FR')} lignes`) : null, currentProjectId ? tr(lang, 'saved', 'enregistré') : tr(lang, 'not saved yet', 'pas encore enregistré')]
        .filter(Boolean).join(' · ')
    : tr(lang, 'Start by importing a file or connecting a database.', 'Commencez par importer un fichier ou connecter une base.');

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 md:px-8 md:py-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 animate-rise-in">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-1 text-sm text-ink-muted">{meta}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <HistoryButton />
        {allDone && (
          <div className="flex gap-2">
            <button onClick={() => setCurrentStep(6)} className="btn btn-secondary btn-sm"><FileText className="h-4 w-4" /> {tr(lang, 'Report', 'Rapport')}</button>
            <button onClick={() => setCurrentStep(5)} className="btn btn-secondary btn-sm"><Share2 className="h-4 w-4" /> {tr(lang, 'Share or export', 'Partager ou exporter')}</button>
          </div>
        )}
        </div>
      </div>

      <LiveDataBar />

      {restoredWithoutData && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            {tr(lang,
              'The data for this project is not available on the server (it was saved before data storage was added). Re-import it to run new AI steps.',
              'Les données de ce projet ne sont pas disponibles sur le serveur (enregistré avant le stockage des données). Réimportez-les pour relancer des étapes IA.')}
          </span>
          <button onClick={() => setCurrentStep(0)} className="btn btn-secondary btn-sm"><Upload className="h-3.5 w-3.5" /> {tr(lang, 'Re-import', 'Réimporter')}</button>
        </div>
      )}

      {/* Next step / completion hero */}
      {next ? (
        <div data-tour="next-step" className="flex flex-col gap-4 rounded-2xl border border-accent-200 bg-accent-50/70 p-5 sm:flex-row sm:items-center animate-rise-in">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-600 text-lg font-semibold text-white">
            {next.status === 'in_progress' ? <Loader2 className="h-5 w-5 animate-spin" /> : nextIndex + 1}
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-accent-700">
              {tr(lang, `Next step · ${nextIndex + 1} of 7`, `Étape suivante · ${nextIndex + 1} sur 7`)}
            </div>
            <div className="mt-0.5 text-lg font-semibold text-ink">{HERO[next.id][lang][0]}</div>
            <p className="text-sm text-ink-soft">
              {next.status === 'error'
                ? tr(lang, 'The last attempt failed. Open the step to try again.', 'La dernière tentative a échoué. Ouvrez l’étape pour réessayer.')
                : HERO[next.id][lang][1]}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {SKIPPABLE.has(next.id) && (
              <button onClick={() => updateStepStatus(next.id, 'skipped')} className="btn btn-ghost">
                {tr(lang, 'Skip', 'Passer')}
              </button>
            )}
            <button onClick={() => openStep(nextIndex)} className="btn btn-accent">
              {HERO[next.id][lang][2]} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div data-tour="next-step" className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 sm:flex-row sm:items-center animate-rise-in">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500">
            <Check className="h-5 w-5 text-white" strokeWidth={3} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">{tr(lang, 'All steps complete', 'Toutes les étapes terminées')}</div>
            <div className="mt-0.5 text-lg font-semibold text-ink">{tr(lang, 'Your dashboard and report are ready', 'Votre tableau de bord et votre rapport sont prêts')}</div>
            <p className="text-sm text-ink-soft">{tr(lang, 'Share it with an embed link, or export it to Power BI or QuickSight.', 'Partagez-le avec un lien d’intégration, ou exportez-le vers Power BI ou QuickSight.')}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button onClick={() => setCurrentStep(6)} className="btn btn-secondary">{tr(lang, 'Read report', 'Lire le rapport')}</button>
            <button onClick={() => setCurrentStep(5)} className="btn btn-accent">{tr(lang, 'Open dashboard', 'Ouvrir le tableau de bord')} <ArrowRight className="h-4 w-4" /></button>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Pipeline checklist */}
        <section data-tour="pipeline" className="card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5">
            <h2 className="text-sm font-semibold text-ink">{tr(lang, 'Pipeline', 'Pipeline')}</h2>
            <span className="text-xs tabular-nums text-ink-muted">{tr(lang, `${doneCount} of 7 done`, `${doneCount} sur 7 terminées`)}</span>
          </div>
          <ol>
            {steps.map((st, i) => {
              const reason = lockReason(steps, i, lang);
              const locked = !!reason && st.status !== 'completed' && st.status !== 'skipped';
              const current = i === nextIndex && !allDone;
              const sub =
                st.status === 'completed' ? doneSub[st.id]
                : st.status === 'skipped' ? (st.id === 'modeling' ? tr(lang, 'Not needed: one table', 'Inutile : une seule table') : tr(lang, 'Skipped', 'Passée'))
                : st.status === 'in_progress' ? tr(lang, 'In progress…', 'En cours…')
                : st.status === 'error' ? tr(lang, 'Something went wrong. Try again.', 'Une erreur est survenue. Réessayez.')
                : locked ? reason
                : current ? HERO[st.id][lang][1]
                : tr(lang, 'Available', 'Disponible');
              const action =
                locked ? null
                : st.status === 'completed' ? (i >= 5 ? tr(lang, 'Open', 'Ouvrir') : tr(lang, 'Review', 'Revoir'))
                : st.status === 'skipped' ? (i === 1 ? null : tr(lang, 'Do it', 'Faire'))
                : current ? tr(lang, 'Start', 'Commencer')
                : tr(lang, 'Open', 'Ouvrir');
              return (
                <li key={st.id} className="border-t border-zinc-100">
                  <button
                    data-tour={`step-${st.id}`}
                    onClick={() => !locked && openStep(i)}
                    disabled={locked || !action}
                    className={`flex w-full items-center gap-3.5 px-5 py-3 text-left transition-colors ${
                      current ? 'bg-accent-50/40' : ''
                    } ${locked || !action ? 'cursor-default' : 'hover:bg-zinc-50'}`}
                  >
                    <Marker status={st.status} n={i + 1} locked={locked} current={current} />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-medium ${locked ? 'text-ink-faint' : 'text-ink'}`}>{STEP_NAMES[st.id][lang === 'fr' ? 1 : 0]}</span>
                      <span className={`flex items-center gap-1 truncate text-xs ${current ? 'text-accent-700' : st.status === 'error' ? 'text-red-600' : 'text-ink-muted'}`}>
                        {locked && <Lock className="h-3 w-3 shrink-0" />}
                        <span className="truncate">{sub}</span>
                      </span>
                    </span>
                    {action && (
                      <span className={`shrink-0 text-sm font-medium ${current ? 'text-accent-700' : 'text-ink-soft'}`}>
                        {action}{current ? ' →' : ''}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Side column */}
        <div className="space-y-4">
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-ink">{tr(lang, 'Data snapshot', 'Aperçu des données')}</h2>
            {hasData ? (
              <>
                {activeTable && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg bg-zinc-50 px-2.5 py-2 text-xs font-medium text-ink-soft">
                    <Database className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="truncate">{isMultiTable ? tableNames.join(', ') : activeTable}</span>
                  </div>
                )}
                <div className="mt-3 flex gap-2">
                  <Stat label={tr(lang, 'Rows', 'Lignes')} value={rows ? (rows >= 10000 ? `${(rows / 1000).toFixed(1)}k` : rows.toLocaleString()) : '–'} />
                  <Stat label={tr(lang, 'Columns', 'Colonnes')} value={cols ? String(cols) : '–'} />
                  <Stat
                    label={score != null ? tr(lang, 'Quality', 'Qualité') : tr(lang, 'Missing', 'Manquantes')}
                    value={score != null ? String(score) : missing.toLocaleString()}
                    tone={score != null ? (score >= 85 ? 'text-emerald-600' : score >= 60 ? 'text-amber-600' : 'text-red-600') : missing ? 'text-amber-600' : undefined}
                  />
                </div>
              </>
            ) : (
              <ul className="mt-3 space-y-3 text-sm">
                {[
                  [tr(lang, 'Profile & clean', 'Profiler et nettoyer'), tr(lang, 'Quality scores and fixes you approve.', 'Scores de qualité et corrections validées par vous.')],
                  [tr(lang, 'Design with AI', 'Concevoir avec l’IA'), tr(lang, 'KPIs and charts computed from your data.', 'KPI et graphiques calculés sur vos données.')],
                  [tr(lang, 'Ship anywhere', 'Diffuser partout'), tr(lang, 'Power BI, QuickSight, or embedded on any site.', 'Power BI, QuickSight, ou intégré sur un site.')],
                ].map(([h, b]) => (
                  <li key={h}>
                    <div className="font-medium text-ink">{h}</div>
                    <div className="text-xs text-ink-muted">{b}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {hasData && !allDone && steps.slice(2).some((st) => !isDone(st)) && (
            <section data-tour="agent-power" className={`card p-4 ${!hasSeenAgentPowerIntro ? 'ring-2 ring-accent-300' : ''}`}>
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Zap className="h-4 w-4 text-accent-600" /> {tr(lang, 'Let Claude finish', 'Laisser Claude terminer')}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {tr(lang,
                  'Runs quality, cleaning, pivot tables, dashboard and report for you. You can review and redo any step afterwards.',
                  'Lance qualité, nettoyage, tableaux croisés, tableau de bord et rapport. Vous pourrez revoir chaque étape ensuite.')}
              </p>
              <button onClick={onRunAll} className="btn btn-secondary btn-sm mt-3 w-full justify-center">
                <Zap className="h-3.5 w-3.5 text-accent-600" /> {tr(lang, 'Run the rest with Claude', 'Tout lancer avec Claude')}
              </button>
            </section>
          )}

          {hasData && !currentProjectId && (
            <section className="card p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <Save className="h-4 w-4 text-ink-muted" /> {tr(lang, 'Save this project', 'Enregistrer ce projet')}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {tr(lang, 'Saved projects appear in the sidebar so you can come back to them.', 'Les projets enregistrés apparaissent dans la barre latérale.')}
              </p>
              <button
                onClick={() => (user ? setIsSaveModalOpen(true) : setIsAuthModalOpen(true))}
                className="btn btn-secondary btn-sm mt-3 w-full justify-center"
              >
                {user ? tr(lang, 'Save project', 'Enregistrer') : tr(lang, 'Sign in to save', 'Se connecter pour enregistrer')}
              </button>
            </section>
          )}

          {allDone && (
            <section className="card p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <BarChart3 className="h-4 w-4 text-ink-muted" /> {tr(lang, 'Deliver to your client', 'Livrer au client')}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                {tr(lang,
                  'From the dashboard: embed it on a website with an embed ID, or export a Power BI project or a QuickSight bundle.',
                  'Depuis le tableau de bord : intégrez-le sur un site avec un identifiant, ou exportez vers Power BI ou QuickSight.')}
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
