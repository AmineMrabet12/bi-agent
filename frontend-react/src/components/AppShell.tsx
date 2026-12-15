import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ProjectSidebar } from './ProjectSidebar';
import { TopBar } from './TopBar';
import { Workflow } from './Workflow';
import { GalleryView } from './GalleryView';
import { SettingsView } from './SettingsView';
import { DataLabView } from './datalab/DataLabView';
import { DataDictionaryModal } from './DataDictionaryModal';
import { useStore } from '../store/useStore';

export const AppShell: React.FC = () => {
  const { currentView, mobileNavOpen, setMobileNavOpen } = useStore();
  return (
    <div className="flex h-screen overflow-hidden bg-surface-subtle">
      <ProjectSidebar className="hidden md:flex" />

      {/* Mobile: the same sidebar as a drawer */}
      <AnimatePresence>
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileNavOpen(false)}
              className="absolute inset-0 bg-zinc-950/30"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.22 }}
              className="absolute inset-y-0 left-0 shadow-2xl"
            >
              <ProjectSidebar onNavigate={() => setMobileNavOpen(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar />
        <main className="flex-1 overflow-hidden">
          {currentView === 'gallery' ? <GalleryView />
            : currentView === 'settings' ? <SettingsView />
            : currentView === 'datalab' ? <DataLabView />
            : <Workflow />}
        </main>
      </div>
      <DataDictionaryModal />
    </div>
  );
};
