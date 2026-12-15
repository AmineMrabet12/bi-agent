/** Data Lab section: sub-tabs. Phase 0 ships Connectors; the other tabs explain what is coming. */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Boxes, Bot, Cable, PlayCircle, Wallet } from 'lucide-react';
import { DataLabTab, useStore } from '../../store/useStore';
import { useCurrentWorkspace } from '../../lib/workspace';
import { ConnectorsHub } from './ConnectorsHub';

export const DATA_LAB_TABS: { id: DataLabTab; icon: React.FC<{ className?: string }> }[] = [
  { id: 'connectors', icon: Cable },
  { id: 'agent', icon: Bot },
  { id: 'blueprints', icon: Boxes },
  { id: 'runs', icon: PlayCircle },
  { id: 'resources', icon: Wallet },
];

export const DataLabView: React.FC = () => {
  const { t } = useTranslation();
  const { user, dataLabTab, openDataLab, setIsAuthModalOpen } = useStore();
  const ws = useCurrentWorkspace();

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <button className="btn btn-primary" onClick={() => setIsAuthModalOpen(true)}>Sign in</button>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-subtle">
      <div className="mx-auto max-w-6xl px-5 py-6 md:px-8 md:py-8">
        <div className="eyebrow">{ws?.name}</div>
        <h1 className="page-title mt-1">{t('lab.title')}</h1>
        <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-zinc-200" aria-label={t('lab.title')}>
          {DATA_LAB_TABS.map(({ id, icon: Icon }) => (
            <button
              key={id}
              onClick={() => openDataLab(id)}
              aria-current={dataLabTab === id ? 'page' : undefined}
              className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors ${
                dataLabTab === id ? 'border-ink font-medium text-ink' : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-4 w-4" /> {t(`lab.tabs.${id}`)}
            </button>
          ))}
        </nav>
        <div className="mt-6">
          {dataLabTab === 'connectors' ? (
            <ConnectorsHub />
          ) : (
            <div className="card flex flex-col items-center px-6 py-14 text-center">
              <p className="text-sm font-medium text-ink">{t('lab.soonTitle')}</p>
              <p className="mt-1 max-w-md text-sm text-ink-muted">{t('lab.soonBody')}</p>
              <button className="btn btn-secondary btn-sm mt-4" onClick={() => openDataLab('connectors')}>
                {t('lab.tabs.connectors')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
