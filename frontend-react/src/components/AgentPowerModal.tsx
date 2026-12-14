import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Loader2, Zap } from 'lucide-react';

interface AgentPowerModalProps {
  isOpen: boolean;
  onClose: () => void;
  logs: string[];
  isComplete: boolean;
  currentAction?: string;
}

export const AgentPowerModal: React.FC<AgentPowerModalProps> = ({ isOpen, onClose, logs, isComplete, currentAction }) => {
  const failed = logs.some((l) => l.startsWith('Agent Power stopped'));
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[2px]"
            onClick={isComplete ? onClose : undefined}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Agent Power"
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-50 text-accent-600">
                <Zap className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">Agent Power</h2>
                <p className="text-sm text-ink-muted">
                  {!isComplete
                    ? 'Running the whole pipeline for you. This takes a minute or two.'
                    : failed
                    ? 'The run stopped before the end. Completed steps were kept.'
                    : 'Done: your dashboard and report are ready.'}
                </p>
              </div>
            </div>

            {!isComplete && currentAction && (
              <div className="mt-5 flex items-center gap-3 rounded-xl border border-accent-100 bg-accent-50/60 px-4 py-3">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent-600" />
                <span className="text-sm font-medium text-accent-800">{currentAction}</span>
              </div>
            )}

            <ol className="mt-5 max-h-64 space-y-2 overflow-y-auto pr-1">
              {logs.map((log, i) => {
                const error = log.startsWith('Agent Power stopped');
                return (
                  <motion.li
                    key={i}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex items-start gap-2.5 text-sm"
                  >
                    <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${error ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600'}`}>
                      {error ? '!' : <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </span>
                    <span className={error ? 'text-red-700' : 'text-ink-soft'}>{log}</span>
                  </motion.li>
                );
              })}
            </ol>

            {isComplete && (
              <div className="mt-6 flex justify-end border-t border-zinc-100 pt-4">
                <button onClick={onClose} className="btn btn-accent">
                  {failed ? 'Close' : 'View results'} <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
