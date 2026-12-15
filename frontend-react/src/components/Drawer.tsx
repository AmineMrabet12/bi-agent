import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { Portal } from './Portal';

/** Right-hand side panel for tools that sit beside the dashboard (ask, comments, alerts, sharing). */
export const Drawer: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, width = 'max-w-md', footer, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={onClose}
              className="absolute inset-0 bg-zinc-950/25"
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label={title}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
              className={`relative flex h-full w-full ${width} flex-col border-l border-zinc-200 bg-white shadow-2xl`}
            >
              <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
                <div className="min-w-0">
                  <h2 className="truncate text-base font-semibold tracking-tight text-ink">{title}</h2>
                  {subtitle && <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>}
                </div>
                <button onClick={onClose} className="btn-icon -mr-2" aria-label="Close">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
              {footer && <div className="border-t border-zinc-100 px-5 py-3">{footer}</div>}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
};

/** Small helper for list rows inside drawers and settings. */
export const Row: React.FC<{ title: React.ReactNode; meta?: React.ReactNode; actions?: React.ReactNode }> = ({ title, meta, actions }) => (
  <div className="flex items-start gap-3 rounded-lg border border-zinc-200 px-3 py-2.5">
    <div className="min-w-0 flex-1">
      <div className="truncate text-sm font-medium text-ink">{title}</div>
      {meta && <div className="mt-0.5 text-xs text-ink-muted">{meta}</div>}
    </div>
    {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
  </div>
);

export const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="rounded-lg border border-dashed border-zinc-200 px-4 py-6 text-center text-sm text-ink-muted">{children}</p>
);

/** Copy text and confirm with a short label change. */
export const CopyButton: React.FC<{ text: string; label?: string }> = ({ text, label = 'Copy' }) => {
  const [done, setDone] = React.useState(false);
  return (
    <button
      className="btn btn-secondary btn-sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? 'Copied' : label}
    </button>
  );
};
