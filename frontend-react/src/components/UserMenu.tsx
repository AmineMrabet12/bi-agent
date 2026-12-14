import React, { useEffect, useRef, useState } from 'react';
import { Crown, FolderOpen, Globe, LogIn, LogOut, Map, Save, Trash2, User as UserIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { useStore } from '../store/useStore';
import { supabase } from '../lib/supabase';
import { SaveProjectModal } from './SaveProjectModal';
import { AuthModal } from './AuthModal';
import { AuthPromptModal } from './AuthPromptModal';
import { PlansModal } from './PlansModal';
import { Modal } from './Modal';
import { restartTour } from './GuidedTour';

const Item: React.FC<{ icon: React.ElementType; onClick: () => void; danger?: boolean; children: React.ReactNode }> = ({
  icon: Icon, onClick, danger, children,
}) => (
  <button
    onClick={onClick}
    className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
      danger ? 'text-red-600 hover:bg-red-50' : 'text-ink-soft hover:bg-zinc-50 hover:text-ink'
    }`}
  >
    <Icon className="h-4 w-4 shrink-0 opacity-70" />
    {children}
  </button>
);

const Confirm: React.FC<{
  open: boolean; title: string; body: string; action: string; onCancel: () => void; onConfirm: () => void;
}> = ({ open, title, body, action, onCancel, onConfirm }) => (
  <Modal isOpen={open} onClose={onCancel} title={title} size="sm">
    <p className="text-sm leading-relaxed text-ink-muted">{body}</p>
    <div className="mt-6 flex justify-end gap-2">
      <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
      <button className="btn btn-danger" onClick={onConfirm}>{action}</button>
    </div>
  </Modal>
);

export const UserMenu: React.FC = () => {
  const {
    user, reset, currentView, setCurrentView, isSaveModalOpen, setIsSaveModalOpen, isAuthModalOpen,
    setIsAuthModalOpen, language, setLanguage,
  } = useStore();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [authPrompt, setAuthPrompt] = useState(false);
  const [plans, setPlans] = useState(false);
  const [confirm, setConfirm] = useState<'logout' | 'reset' | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const gated = (action: () => void) => (user ? action() : setAuthPrompt(true));
  const initials = (user?.email || '?').slice(0, 2).toUpperCase();

  const doReset = () => {
    setConfirm(null);
    reset();
    toast.success('Workspace cleared');
  };

  const doSignOut = async () => {
    setConfirm(null);
    const { error } = await supabase.auth.signOut();
    if (error) toast.error(error.message);
    else {
      reset();
      toast.success('Signed out');
    }
  };

  return (
    <div data-tour="user-menu" className="relative flex items-center gap-2" ref={ref}>
      {currentView === 'gallery' ? (
        <button onClick={() => gated(() => setCurrentView('workflow'))} className="btn btn-secondary btn-sm">
          <FolderOpen className="h-4 w-4" />
          {t('backToWorkspace')}
        </button>
      ) : (
        <>
          <button onClick={() => gated(() => setCurrentView('gallery'))} className="btn btn-ghost btn-sm" title={t('gallery')}>
            <FolderOpen className="h-4 w-4" />
            <span className="hidden sm:inline">{t('gallery')}</span>
          </button>
          <button onClick={() => gated(() => setIsSaveModalOpen(true))} className="btn btn-primary btn-sm" title={t('saveProject')}>
            <Save className="h-4 w-4" />
            <span className="hidden sm:inline">{t('saveProject')}</span>
          </button>
        </>
      )}

      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Account menu"
        className={`ml-1 flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2 ${
          user ? 'bg-accent-600 text-white' : 'bg-zinc-100 text-ink-muted hover:bg-zinc-200'
        }`}
      >
        {user ? initials : <UserIcon className="h-4 w-4" />}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-60 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl animate-rise-in">
          {user && (
            <div className="mb-1 border-b border-zinc-100 px-2.5 pb-2.5 pt-1.5">
              <div className="text-xs text-ink-muted">Signed in as</div>
              <div className="truncate text-sm font-medium text-ink">{user.email}</div>
            </div>
          )}
          <Item icon={Globe} onClick={() => setLanguage(language === 'en' ? 'fr' : 'en')}>
            {t('language')}: {language === 'en' ? 'English' : 'Français'}
          </Item>
          <Item icon={Crown} onClick={() => { setOpen(false); setPlans(true); }}>{t('upgradePlan')}</Item>
          <Item
            icon={Map}
            onClick={() => {
              setOpen(false);
              restartTour();
            }}
          >
            {t('restartGuidedTour')}
          </Item>
          <div className="my-1 border-t border-zinc-100" />
          {user ? (
            <>
              <Item icon={Trash2} onClick={() => { setOpen(false); setConfirm('reset'); }}>{t('eraseWorkspace')}</Item>
              <Item icon={LogOut} danger onClick={() => { setOpen(false); setConfirm('logout'); }}>{t('signOut')}</Item>
            </>
          ) : (
            <Item icon={LogIn} onClick={() => { setOpen(false); setIsAuthModalOpen(true); }}>
              {language === 'en' ? 'Sign in / Register' : "Connexion / S'inscrire"}
            </Item>
          )}
        </div>
      )}

      <Confirm
        open={confirm === 'reset'}
        title="Clear workspace?"
        body="This removes the uploaded data, models, pivot tables and dashboards from this workspace. Saved projects are not affected."
        action="Clear workspace"
        onCancel={() => setConfirm(null)}
        onConfirm={doReset}
      />
      <Confirm
        open={confirm === 'logout'}
        title="Sign out?"
        body="Unsaved pipeline progress and dashboards in this workspace will be lost."
        action="Sign out"
        onCancel={() => setConfirm(null)}
        onConfirm={doSignOut}
      />

      <SaveProjectModal isOpen={isSaveModalOpen} onClose={() => setIsSaveModalOpen(false)} />
      <AuthModal isOpen={isAuthModalOpen} onClose={() => setIsAuthModalOpen(false)} />
      <PlansModal isOpen={plans} onClose={() => setPlans(false)} />
      <AuthPromptModal
        isOpen={authPrompt}
        onClose={() => setAuthPrompt(false)}
        onContinueToAuth={() => {
          setAuthPrompt(false);
          setIsAuthModalOpen(true);
        }}
      />
    </div>
  );
};
