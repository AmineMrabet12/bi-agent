import { Toaster } from 'react-hot-toast';
import { AppShell } from './components/AppShell';
import { ErrorPopup } from './components/ErrorPopup';
import { Analytics } from "@vercel/analytics/react";
import { useEffect } from 'react';
import { getMe } from './services/api';
import { loadStoredSession, setAuthSession, signOut } from './lib/auth';
import { useStore } from './store/useStore';
import { GuidedTour } from './components/GuidedTour';
import { useTranslation } from 'react-i18next';
import { handleUrlActions } from './lib/urlActions';

function App() {
  const { setUser, setSession, language } = useStore();
  const { i18n } = useTranslation();

  useEffect(() => {
    if (i18n.language !== language) {
      i18n.changeLanguage(language);
    }
  }, [language, i18n]);

  useEffect(() => {
    // Restore the saved sign-in, then confirm it with the API (the account may be gone).
    const stored = loadStoredSession();
    handleUrlActions(!!stored);
    if (!stored) {
      setSession(null);
      setUser(null);
      useStore.getState().reset();
      return;
    }
    setAuthSession(stored);
    getMe()
      .then(({ user }) => setAuthSession({ ...stored, user }))
      .catch((err) => {
        if (err?.response?.status === 401) signOut();
      });
  }, []);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const state = useStore.getState();
      if (!state.user && state.sessionId) {
        e.preventDefault();
        e.returnValue = '';
        setTimeout(() => {
          useStore.getState().setIsAuthModalOpen(true);
        }, 100);
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  return (
    <div className="h-screen overflow-hidden">
      <AppShell />
      <ErrorPopup />
      <GuidedTour />
      <Toaster
        position="bottom-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: '#18181b',
            color: '#fafafa',
            padding: '10px 14px',
            borderRadius: '10px',
            fontSize: '14px',
            fontWeight: 500,
            boxShadow: '0 8px 24px -6px rgb(0 0 0 / 0.25)',
          },
          success: { iconTheme: { primary: '#22c55e', secondary: '#18181b' } },
          error: { iconTheme: { primary: '#f87171', secondary: '#18181b' } },
        }}
      />
      <Analytics />
    </div>
  );
}

export default App;
