import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Circle, Loader2, AlertCircle, SkipForward, Database, GitBranch, Sparkles, BarChart3, FileText, Activity, TableProperties } from 'lucide-react';
import { PipelineStep } from '../store/useStore';
import { useTranslation } from 'react-i18next';

interface WorkflowBoxProps {
  step: PipelineStep;
  index: number;
  onClick: () => void;
  isActive: boolean;
  totalSteps?: number;
}

const icons = {
  upload: Database,
  data_quality: Activity,
  modeling: GitBranch,
  tcd: TableProperties,
  cleaning: Sparkles,
  dashboard: BarChart3,
  report: FileText,
};

const statusConfig = {
  pending: {
    icon: Circle,
    color: 'text-gray-400',
    bgColor: 'bg-gray-100 border-gray-300',
    pulse: false,
  },
  in_progress: {
    icon: Loader2,
    color: 'text-blue-500',
    bgColor: 'bg-blue-50 border-blue-300',
    pulse: true,
  },
  completed: {
    icon: CheckCircle2,
    color: 'text-green-500',
    bgColor: 'bg-green-50 border-green-300',
    pulse: false,
  },
  error: {
    icon: AlertCircle,
    color: 'text-red-500',
    bgColor: 'bg-red-50 border-red-300',
    pulse: false,
  },
  skipped: {
    icon: SkipForward,
    color: 'text-yellow-500',
    bgColor: 'bg-yellow-50 border-yellow-300',
    pulse: false,
  },
  review: {
    icon: Sparkles,
    color: 'text-purple-600',
    bgColor: 'bg-purple-50 border-purple-300',
    pulse: true,
  }
};

export const WorkflowBox: React.FC<WorkflowBoxProps> = ({ step, index, onClick, isActive }) => {
  const { t } = useTranslation();
  const config = statusConfig[step.status];
  const Icon = icons[step.id as keyof typeof icons] || Circle;
  const StatusIcon = config.icon;

  const getStepKey = (id: string) => {
    switch (id) {
      case 'upload': return 'stepUpload';
      case 'modeling': return 'stepModeling';
      case 'data_quality': return 'stepDataQuality';
      case 'cleaning': return 'stepCleanData';
      case 'tcd': return 'stepPivotTables';
      case 'dashboard': return 'stepDashboard';
      case 'report': return 'stepReport';
      default: return id;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      className="relative w-full flex justify-center"
    >
      <motion.div
        data-tour={`box-${step.id}`}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={onClick}
        className={`
          relative w-full aspect-square max-w-[11rem] min-w-0 rounded-xl border-2 cursor-pointer z-10
          ${config.bgColor}
          ${isActive ? 'ring-4 ring-blue-400 ring-offset-2' : ''}
          transition-all duration-300
          flex flex-col items-center justify-center gap-1 sm:gap-2 p-2
          shadow-lg hover:shadow-xl
          m-1
        `}
        style={{ pointerEvents: 'auto', cursor: 'pointer' }}
      >
        {/* Status Badge */}
        <div className="absolute top-1 right-1 sm:top-2 sm:right-2">
          <StatusIcon
            className={`w-4 h-4 sm:w-5 sm:h-5 ${config.color} ${config.pulse ? 'animate-spin' : ''}`}
          />
        </div>

        {/* Main Icon */}
        <Icon className="w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 text-gray-700 flex-shrink-0" />

        {/* Step Name */}
        <h3 className="text-xs sm:text-sm md:text-base font-semibold text-gray-800 text-center leading-tight line-clamp-2">{t(getStepKey(step.id))}</h3>

        {/* Status Text */}
        <p className="text-[10px] sm:text-xs text-gray-600 capitalize truncate w-full text-center">{step.status.replace('_', ' ')}</p>

        {/* Success Badge */}
        {step.status === 'completed' && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -bottom-2 sm:-bottom-3 bg-green-500 text-white px-2 py-0.5 sm:px-3 sm:py-1 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap"
          >
            ✓ Success
          </motion.div>
        )}

        {/* Skipped Badge */}
        {step.status === 'skipped' && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -bottom-2 sm:-bottom-3 bg-yellow-500 text-white px-2 py-0.5 sm:px-3 sm:py-1 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap"
          >
            ⏭ Skipped
          </motion.div>
        )}
        {/* Review Badge */}
        {step.status === 'review' && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -bottom-2 sm:-bottom-3 bg-purple-600 text-white px-2 py-0.5 sm:px-3 sm:py-1 rounded-full text-[10px] sm:text-xs font-semibold whitespace-nowrap"
          >
            Review
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  );
};

