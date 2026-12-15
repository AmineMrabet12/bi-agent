import React from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Menu } from 'lucide-react';
import { useStore } from '../store/useStore';
import { UserMenu } from './UserMenu';
import { BrandMark } from './BrandMark';

const STEP = {
  en: ['Import', 'Modeling', 'Data quality', 'Cleaning', 'Pivot tables', 'Dashboard', 'Report'],
  fr: ['Import', 'Modélisation', 'Qualité', 'Nettoyage', 'Tableaux croisés', 'Tableau de bord', 'Rapport'],
};

export const TopBar: React.FC = () => {
  const { currentStep, currentView, currentProjectName, language, setCurrentStep, setCurrentView, setMobileNavOpen, dataLabTab, openDataLab } = useStore();
  const { t } = useTranslation();
  const fr = language === 'fr';
  const project = currentProjectName || (fr ? 'Projet sans titre' : 'Untitled project');

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 md:px-6">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <button onClick={() => setMobileNavOpen(true)} className="btn-icon -ml-1 md:hidden" aria-label="Open menu">
          <Menu className="h-4 w-4" />
        </button>
        <BrandMark className="mr-1 md:hidden" />
        <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 md:flex">
          {currentView === 'datalab' ? (
            <>
              <button onClick={() => openDataLab('connectors')} className="text-ink-muted hover:text-ink">{t('lab.title')}</button>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
              <span className="truncate font-medium text-ink">{t(`lab.tabs.${dataLabTab}`)}</span>
            </>
          ) : (
            <button onClick={() => setCurrentView('gallery')} className="text-ink-muted hover:text-ink">
              {fr ? 'Projets' : 'Projects'}
            </button>
          )}
          {currentView === 'workflow' && (
            <>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
              <button
                onClick={() => setCurrentStep(-1)}
                className={`truncate ${currentStep === -1 ? 'font-medium text-ink' : 'text-ink-muted hover:text-ink'}`}
              >
                {project}
              </button>
              {currentStep >= 0 && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                  <span className="truncate font-medium text-ink">{STEP[fr ? 'fr' : 'en'][currentStep]}</span>
                </>
              )}
            </>
          )}
        </nav>
      </div>
      <UserMenu />
    </header>
  );
};
