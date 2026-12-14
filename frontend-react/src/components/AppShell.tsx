import React from 'react';
import { SidebarNav } from './SidebarNav';
import { TopBar } from './TopBar';
import { Workflow } from './Workflow';
import { GalleryView } from './GalleryView';
import { DataDictionaryModal } from './DataDictionaryModal';
import { useStore } from '../store/useStore';

export const AppShell: React.FC = () => {
  const { currentView } = useStore();
  if (currentView === 'gallery') return <GalleryView />;
  return (
    <div className="flex h-screen overflow-hidden bg-surface-subtle">
      <SidebarNav />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar />
        <main className="flex-1 overflow-hidden">
          <Workflow />
        </main>
      </div>
      <DataDictionaryModal />
    </div>
  );
};
