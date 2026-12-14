import React from 'react';
import {
  AlertCircle, BarChart3, Check, Database, FileText, GitBranch, LayoutGrid, Loader2, ShieldCheck,
  SkipForward, Sparkles, TableProperties,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { BrandMark } from './BrandMark';

const stepIcons: Record<string, React.ComponentType<{ className?: string }>> = {
  upload: Database,
  modeling: GitBranch,
  data_quality: ShieldCheck,
  cleaning: Sparkles,
  tcd: TableProperties,
  dashboard: BarChart3,
  report: FileText,
};

const stepKeys: Record<string, string> = {
  upload: 'stepUpload',
  modeling: 'stepModeling',
  data_quality: 'stepDataQuality',
  cleaning: 'stepCleanData',
  tcd: 'stepPivotTables',
  dashboard: 'stepDashboard',
  report: 'stepReport',
};

const Status: React.FC<{ status: string }> = ({ status }) => {
  switch (status) {
    case 'completed':
      return (
        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/10">
          <Check className="h-2.5 w-2.5 text-emerald-600" strokeWidth={3} />
        </span>
      );
    case 'in_progress':
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-600" />;
    case 'error':
      return <AlertCircle className="h-3.5 w-3.5 text-red-500" />;
    case 'skipped':
      return <SkipForward className="h-3.5 w-3.5 text-ink-faint" />;
    default:
      return null;
  }
};

export const SidebarNav: React.FC = () => {
  const { steps, currentStep, setCurrentStep, setErrorPopup } = useStore();
  const { t } = useTranslation();

  const handleStepClick = (index: number) => {
    if (currentStep === index) {
      setCurrentStep(-1);
      return;
    }
    if (steps[index].status === 'skipped' && index !== 2 && index !== 3 && index !== 4) {
      toast(`${steps[index].name} was skipped`);
      return;
    }
    const prevStepDone =
      index === 0 ||
      steps[index - 1].status === 'completed' ||
      steps[index - 1].status === 'skipped' ||
      (index === 4 && steps[3].status === 'pending') ||
      (index === 5 && (steps[4].status === 'pending' || steps[3].status === 'pending'));
    if (prevStepDone) setCurrentStep(index);
    else setErrorPopup(`Please complete ${steps[index - 1].name} first`);
  };

  const done = steps.filter((s) => s.status === 'completed' || s.status === 'skipped').length;

  return (
    <aside className="hidden h-full w-60 shrink-0 flex-col border-r border-zinc-200 bg-white md:flex">
      <div className="flex h-14 items-center px-5">
        <BrandMark />
      </div>

      <div className="px-3 pt-3">
        <button
          onClick={() => setCurrentStep(-1)}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors ${
            currentStep === -1 ? 'bg-zinc-100 text-ink' : 'text-ink-muted hover:bg-zinc-50 hover:text-ink'
          }`}
        >
          <LayoutGrid className="h-4 w-4 shrink-0" />
          Overview
        </button>
      </div>

      <nav data-tour="pipeline" className="flex-1 overflow-y-auto px-3 py-4">
        <p className="eyebrow px-2.5 pb-2">Pipeline</p>
        {steps.map((step, index) => {
          const Icon = stepIcons[step.id] || Database;
          const active = currentStep === index;
          const locked =
            step.status === 'pending' &&
            index > 0 &&
            steps[index - 1].status !== 'completed' &&
            steps[index - 1].status !== 'skipped' &&
            index !== 4 &&
            index !== 5;
          return (
            <button
              key={step.id}
              data-tour={`step-${step.id}`}
              onClick={() => !locked && handleStepClick(index)}
              aria-current={active ? 'page' : undefined}
              disabled={locked}
              className={`group mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                active
                  ? 'bg-accent-50 font-medium text-accent-700'
                  : locked
                  ? 'cursor-not-allowed text-zinc-300'
                  : 'text-ink-soft hover:bg-zinc-50 hover:text-ink'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-accent-600' : locked ? '' : 'text-ink-faint group-hover:text-ink-muted'}`} />
              <span className="flex-1 truncate">{t(stepKeys[step.id] || step.id)}</span>
              <Status status={step.status} />
            </button>
          );
        })}
      </nav>

      <div className="border-t border-zinc-100 px-5 py-4">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="text-ink-muted">Progress</span>
          <span className="font-medium tabular-nums text-ink-soft">{done}/{steps.length}</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-zinc-100">
          <div className="h-full rounded-full bg-accent-600 transition-all duration-500" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </div>
    </aside>
  );
};
