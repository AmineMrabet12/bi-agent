import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Compass, X } from 'lucide-react';
import { useStore } from '../store/useStore';

const STORAGE_KEY = 'agentbi_tour_seen';
const START_EVENT = 'agentbi:start-tour';

/** Re-open the tour from anywhere (e.g. the account menu), without a page reload. */
export const restartTour = () => {
  localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new Event(START_EVENT));
};

type Lang = 'en' | 'fr';
type Text = Record<Lang, string>;

interface TourStep {
  /** Candidate selectors; the first one that is visible on screen is highlighted. */
  targets: string[];
  title: Text;
  body: Text;
  /** Preferred side for the card; it flips automatically when there is no room. */
  side: 'right' | 'bottom' | 'left' | 'top';
  /** Skip this step when none of its targets is on screen. */
  optional?: boolean;
}

const STEPS: TourStep[] = [
  {
    targets: ['[data-tour="pipeline"]', '[data-tour="card-upload"]'],
    side: 'right',
    title: { en: 'Your analysis pipeline', fr: "Votre pipeline d'analyse" },
    body: {
      en: 'Seven steps take you from raw data to a finished report. A check mark shows a completed step, and each step unlocks the next.',
      fr: 'Sept étapes vous mènent des données brutes au rapport final. Une coche indique une étape terminée, et chaque étape débloque la suivante.',
    },
  },
  {
    targets: ['[data-tour="step-upload"]', '[data-tour="import-data"]', '[data-tour="card-upload"]'],
    side: 'right',
    title: { en: 'Import your data', fr: 'Importez vos données' },
    body: {
      en: 'Upload a CSV or Excel file, or connect a PostgreSQL, MySQL or SQL Server database. Your data stays private to your workspace.',
      fr: 'Importez un fichier CSV ou Excel, ou connectez une base PostgreSQL, MySQL ou SQL Server. Vos données restent privées dans votre espace.',
    },
  },
  {
    targets: ['[data-tour="step-modeling"]', '[data-tour="card-modeling"]'],
    side: 'right',
    title: { en: 'Model several tables', fr: 'Modélisez plusieurs tables' },
    body: {
      en: 'With more than one table, Claude proposes the relationships and a star schema. Review them, then join the tables in one click.',
      fr: "Avec plusieurs tables, Claude propose les relations et un schéma en étoile. Validez-les, puis joignez les tables en un clic.",
    },
  },
  {
    targets: ['[data-tour="step-data_quality"]', '[data-tour="card-data_quality"]'],
    side: 'right',
    title: { en: 'Check quality, then clean', fr: 'Contrôlez la qualité, puis nettoyez' },
    body: {
      en: 'Get completeness, uniqueness and consistency scores. Claude then suggests cleaning fixes, and nothing changes until you approve them.',
      fr: "Obtenez des scores de complétude, d'unicité et de cohérence. Claude propose ensuite des corrections, appliquées seulement après votre validation.",
    },
  },
  {
    targets: ['[data-tour="step-tcd"]', '[data-tour="card-tcd"]'],
    side: 'right',
    title: { en: 'Pivot tables', fr: 'Tableaux croisés dynamiques' },
    body: {
      en: 'Claude suggests the pivot tables worth looking at for your columns, and computes them instantly.',
      fr: 'Claude suggère les tableaux croisés les plus utiles pour vos colonnes et les calcule instantanément.',
    },
  },
  {
    targets: ['[data-tour="step-dashboard"]', '[data-tour="card-dashboard"]'],
    side: 'right',
    title: { en: 'An AI-designed dashboard', fr: 'Un tableau de bord conçu par l’IA' },
    body: {
      en: 'Claude picks the KPIs and charts; every number is computed from your real data. Ask for changes on any chart, export to Power BI or QuickSight, or share it on a client website with an embed ID.',
      fr: "Claude choisit les KPI et les graphiques ; chaque chiffre est calculé sur vos données réelles. Modifiez un graphique en langage naturel, exportez vers Power BI ou QuickSight, ou intégrez-le sur un site client avec un identifiant.",
    },
  },
  {
    targets: ['[data-tour="step-report"]', '[data-tour="card-report"]'],
    side: 'right',
    title: { en: 'Executive report', fr: 'Rapport de synthèse' },
    body: {
      en: 'Turn the dashboard into a written report: summary, key findings, recommendations and an analysis of every chart. Print it or save it as PDF.',
      fr: 'Transformez le tableau de bord en rapport : synthèse, constats clés, recommandations et analyse de chaque graphique. Imprimez-le ou enregistrez-le en PDF.',
    },
  },
  {
    targets: ['[data-tour="agent-power"]'],
    side: 'bottom',
    optional: true,
    title: { en: 'Agent Power: run everything', fr: 'Agent Power : tout automatiser' },
    body: {
      en: 'Short on time? Run quality, cleaning, pivot tables, dashboard and report in one go.',
      fr: 'Pressé ? Lancez qualité, nettoyage, tableaux croisés, tableau de bord et rapport en une seule fois.',
    },
  },
  {
    targets: ['[data-tour="user-menu"]'],
    side: 'bottom',
    title: { en: 'Save and come back', fr: 'Enregistrez et revenez' },
    body: {
      en: 'Save your work as a project and reopen it from the gallery. The account menu also switches the language and restarts this tour.',
      fr: 'Enregistrez votre travail en projet et rouvrez-le depuis la galerie. Le menu du compte permet aussi de changer de langue et de relancer cette visite.',
    },
  },
];

const UI = {
  en: {
    welcome: 'Welcome',
    heading: 'Take a quick tour?',
    intro: (n: number) => `A ${n}-step walkthrough of how to go from a raw file to a dashboard you can share. It takes about a minute.`,
    skip: 'Not now',
    start: 'Start the tour',
    step: (i: number, n: number) => `${i} of ${n}`,
    back: 'Back',
    next: 'Next',
    done: 'Done',
    close: 'Close tour',
  },
  fr: {
    welcome: 'Bienvenue',
    heading: 'Une visite rapide ?',
    intro: (n: number) => `Un parcours en ${n} étapes pour passer d'un fichier brut à un tableau de bord partageable. Environ une minute.`,
    skip: 'Plus tard',
    start: 'Commencer la visite',
    step: (i: number, n: number) => `${i} sur ${n}`,
    back: 'Retour',
    next: 'Suivant',
    done: 'Terminer',
    close: 'Fermer la visite',
  },
};

const PAD = 8; // spotlight padding around the target
const GAP = 14; // space between spotlight and card
const EDGE = 12; // minimum distance from the viewport edge
const CARD_W = 340;

function findTarget(step: TourStep): Element | null {
  for (const sel of step.targets) {
    for (const el of Array.from(document.querySelectorAll(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

function placeCard(rect: DOMRect | null, side: TourStep['side'], h: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(CARD_W, vw - EDGE * 2);
  if (!rect) return { top: (vh - h) / 2, left: (vw - w) / 2, width: w };

  const box = { top: rect.top - PAD, left: rect.left - PAD, right: rect.right + PAD, bottom: rect.bottom + PAD };
  const room = {
    right: vw - box.right - GAP - EDGE >= w,
    left: box.left - GAP - EDGE >= w,
    bottom: vh - box.bottom - GAP - EDGE >= h,
    top: box.top - GAP - EDGE >= h,
  };
  const order: TourStep['side'][] = [side, 'right', 'bottom', 'left', 'top'];
  const chosen = order.find((s) => room[s]) || 'bottom';

  let top: number;
  let left: number;
  if (chosen === 'right' || chosen === 'left') {
    left = chosen === 'right' ? box.right + GAP : box.left - GAP - w;
    top = rect.top + rect.height / 2 - h / 2;
  } else {
    top = chosen === 'bottom' ? box.bottom + GAP : box.top - GAP - h;
    left = rect.left + rect.width / 2 - w / 2;
  }
  left = Math.max(EDGE, Math.min(left, vw - w - EDGE));
  top = Math.max(EDGE, Math.min(top, vh - h - EDGE));
  return { top, left, width: w };
}

export const GuidedTour: React.FC = () => {
  const language = useStore((s) => s.language);
  const lang: Lang = language === 'fr' ? 'fr' : 'en';
  const t = UI[lang];

  const [phase, setPhase] = useState<'hidden' | 'prompt' | 'tour'>('hidden');
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardH, setCardH] = useState(220);
  const cardRef = useRef<HTMLDivElement>(null);

  // Steps whose targets are missing (e.g. Agent Power before any upload) are dropped.
  const steps = useMemo(
    () => (phase === 'tour' ? STEPS.filter((s) => !s.optional || findTarget(s)) : STEPS),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase],
  );
  const step = steps[Math.min(index, steps.length - 1)];

  // First visit: offer the tour once the app has settled.
  useEffect(() => {
    if (localStorage.getItem(STORAGE_KEY)) return;
    const timer = setTimeout(() => setPhase((p) => (p === 'hidden' ? 'prompt' : p)), 1200);
    return () => clearTimeout(timer);
  }, []);

  // Restart requested from the account menu.
  useEffect(() => {
    const start = () => {
      setIndex(0);
      setPhase('tour');
    };
    window.addEventListener(START_EVENT, start);
    return () => window.removeEventListener(START_EVENT, start);
  }, []);

  const finish = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, 'true');
    setPhase('hidden');
    setIndex(0);
  }, []);

  const next = useCallback(() => {
    if (index < steps.length - 1) setIndex((i) => i + 1);
    else finish();
  }, [index, steps.length, finish]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // Track the highlighted element (layout shifts, scrolling, resizing, late renders).
  useEffect(() => {
    if (phase !== 'tour' || !step) return;
    const el = findTarget(step);
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = findTarget(step);
        const r = target ? target.getBoundingClientRect() : null;
        setRect((prev) =>
          prev && r && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height ? prev : r,
        );
      });
    };
    measure();
    const poll = window.setInterval(measure, 500);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(poll);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [phase, step]);

  useLayoutEffect(() => {
    if (cardRef.current) setCardH(cardRef.current.offsetHeight);
  }, [phase, index, lang, rect]);

  // Keyboard: arrows / Enter to move, Escape to close.
  useEffect(() => {
    if (phase === 'hidden') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      if (phase !== 'tour') return;
      if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        next();
      }
      if (e.key === 'ArrowLeft') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, next, back, finish]);

  if (phase === 'hidden') return null;

  if (phase === 'prompt') {
    return (
      <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[2px]"
          onClick={finish}
        />
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tour-heading"
          initial={{ opacity: 0, y: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
          className="relative w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-7 shadow-2xl"
        >
          <button onClick={finish} className="btn-icon absolute right-3 top-3" aria-label={t.close}>
            <X className="h-4 w-4" />
          </button>
          <span className="mb-5 flex h-10 w-10 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
            <Compass className="h-5 w-5" />
          </span>
          <div className="eyebrow">{t.welcome}</div>
          <h2 id="tour-heading" className="mt-1 text-xl font-semibold tracking-tight text-ink">{t.heading}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">{t.intro(STEPS.filter((s) => !s.optional || findTarget(s)).length)}</p>
          <div className="mt-7 flex justify-end gap-2">
            <button onClick={finish} className="btn btn-ghost">{t.skip}</button>
            <button
              onClick={() => {
                setIndex(0);
                setPhase('tour');
              }}
              className="btn btn-accent"
              autoFocus
            >
              {t.start}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  const pos = placeCard(rect, step.side, cardH);
  const last = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[200]" role="dialog" aria-modal="true" aria-labelledby="tour-step-title">
      {/* Dimmed backdrop with a spotlight cut-out around the target */}
      <svg className="pointer-events-auto absolute inset-0 h-full w-full" onClick={finish} aria-hidden>
        <defs>
          <mask id="agentbi-tour-mask">
            <rect width="100%" height="100%" fill="white" />
            {rect && (
              <motion.rect
                initial={false}
                animate={{ x: rect.left - PAD, y: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
                transition={{ type: 'spring', stiffness: 320, damping: 34 }}
                rx={10}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgb(9 9 11 / 0.55)" mask="url(#agentbi-tour-mask)" />
      </svg>
      {rect && (
        <motion.div
          className="pointer-events-none absolute rounded-[10px] ring-2 ring-accent-500/80"
          initial={false}
          animate={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
          transition={{ type: 'spring', stiffness: 320, damping: 34 }}
        />
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={index}
          ref={cardRef}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0, top: pos.top, left: pos.left }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
          style={{ width: pos.width, top: pos.top, left: pos.left }}
          className="absolute rounded-xl border border-zinc-200 bg-white p-5 shadow-2xl"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium tabular-nums text-accent-700">{t.step(index + 1, steps.length)}</span>
            <button onClick={finish} className="btn-icon -mr-2 -mt-1 h-7 w-7" aria-label={t.close}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <h3 id="tour-step-title" className="text-[15px] font-semibold text-ink">{step.title[lang]}</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">{step.body[lang]}</p>

          <div className="mt-5 flex items-center justify-between">
            <div className="flex gap-1" aria-hidden>
              {steps.map((_, i) => (
                <span
                  key={i}
                  className={`h-1.5 rounded-full transition-all ${i === index ? 'w-4 bg-accent-600' : 'w-1.5 bg-zinc-200'}`}
                />
              ))}
            </div>
            <div className="flex gap-1.5">
              {index > 0 && (
                <button onClick={back} className="btn btn-ghost btn-sm">
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {t.back}
                </button>
              )}
              <button onClick={next} className="btn btn-accent btn-sm" autoFocus>
                {last ? t.done : t.next}
                {!last && <ArrowRight className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
