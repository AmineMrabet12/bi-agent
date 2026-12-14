import React from 'react';
import { ChevronRight, Table2 } from 'lucide-react';
import { useStore } from '../store/useStore';
import { UserMenu } from './UserMenu';
import { BrandMark } from './BrandMark';

export const TopBar: React.FC = () => {
  const { tableNames, isMultiTable, selectedTable, steps, currentStep } = useStore();
  const activeTable = isMultiTable ? selectedTable || tableNames[0] : tableNames[0];
  const hasData = steps[0]?.status === 'completed';
  const stepName = currentStep >= 0 ? steps[currentStep]?.name : 'Overview';

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 bg-white/80 px-4 backdrop-blur md:px-6">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <BrandMark className="mr-2 md:hidden" />
        <span className="hidden font-medium text-ink md:inline">{hasData ? 'Workspace' : 'New workspace'}</span>
        {hasData && activeTable && (
          <>
            <ChevronRight className="hidden h-3.5 w-3.5 text-zinc-300 md:block" />
            <span className="hidden min-w-0 items-center gap-1.5 text-ink-muted md:flex">
              <Table2 className="h-3.5 w-3.5" />
              <span className="truncate">{activeTable}</span>
            </span>
          </>
        )}
        <ChevronRight className="hidden h-3.5 w-3.5 text-zinc-300 md:block" />
        <span className="hidden truncate text-ink-muted md:inline">{stepName}</span>
      </div>
      <UserMenu />
    </header>
  );
};
