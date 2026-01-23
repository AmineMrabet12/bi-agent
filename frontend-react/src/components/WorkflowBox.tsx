import React from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Circle, Loader2, AlertCircle, SkipForward, Database, GitBranch, Sparkles, BarChart3 } from 'lucide-react';
import { PipelineStep } from '../store/useStore';

interface WorkflowBoxProps {
  step: PipelineStep;
  index: number;
  onClick: () => void;
  isActive: boolean;
}

const icons = {
  upload: Database,
  modeling: GitBranch,
  cleaning: Sparkles,
  dashboard: BarChart3,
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
};

export const WorkflowBox: React.FC<WorkflowBoxProps> = ({ step, index, onClick, isActive }) => {
  const config = statusConfig[step.status];
  const Icon = icons[step.id as keyof typeof icons] || Circle;
  const StatusIcon = config.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1 }}
      className="relative"
    >
      {/* Connection Line */}
      {index > 0 && (
        <div className="absolute left-0 top-1/2 -translate-x-full w-16 h-0.5 bg-gray-300" />
      )}
      
      <motion.div
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={onClick}
        className={`
          relative w-48 h-48 rounded-xl border-2 cursor-pointer z-10
          ${config.bgColor}
          ${isActive ? 'ring-4 ring-blue-400 ring-offset-2' : ''}
          transition-all duration-300
          flex flex-col items-center justify-center gap-3
          shadow-lg hover:shadow-xl
        `}
        style={{ pointerEvents: 'auto', cursor: 'pointer' }}
      >
        {/* Status Badge */}
        <div className="absolute top-2 right-2">
          <StatusIcon
            className={`w-6 h-6 ${config.color} ${config.pulse ? 'animate-spin' : ''}`}
          />
        </div>

        {/* Main Icon */}
        <Icon className="w-16 h-16 text-gray-700" />

        {/* Step Name */}
        <h3 className="text-lg font-semibold text-gray-800">{step.name}</h3>

        {/* Status Text */}
        <p className="text-sm text-gray-600 capitalize">{step.status.replace('_', ' ')}</p>

        {/* Success Badge */}
        {step.status === 'completed' && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -bottom-3 bg-green-500 text-white px-3 py-1 rounded-full text-xs font-semibold"
          >
            ✓ Success
          </motion.div>
        )}
        
        {/* Skipped Badge */}
        {step.status === 'skipped' && (
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            className="absolute -bottom-3 bg-yellow-500 text-white px-3 py-1 rounded-full text-xs font-semibold"
          >
            ⏭ Skipped
          </motion.div>
        )}
      </motion.div>
    </motion.div>
  );
};

