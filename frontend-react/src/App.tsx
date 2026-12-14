import { Toaster } from 'react-hot-toast';
import { AppShell } from './components/AppShell';
import { ErrorPopup } from './components/ErrorPopup';
import { Analytics } from "@vercel/analytics/react";
import { useEffect } from 'react';
import { supabase } from './lib/supabase';
import { useStore } from './store/useStore';
import { GuidedTour } from './components/GuidedTour';
import { Session, AuthChangeEvent } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';

function App() {
  const { setUser, setSession, language } = useStore();
  const { i18n } = useTranslation();

  useEffect(() => {
    if (i18n.language !== language) {
      i18n.changeLanguage(language);
    }
  }, [language, i18n]);

  useEffect(() => {
    supabase.auth.getSession().then((response: any) => {
      const session = response.data.session;
      setSession(session);
      setUser(session?.user ?? null);
      if (!session) {
        useStore.getState().reset();
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        setSession(session);
        setUser(session?.user ?? null);
        if (event === 'SIGNED_OUT') {
          useStore.getState().reset();
        }
      }
    );

    return () => subscription.unsubscribe();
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
