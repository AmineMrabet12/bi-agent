import { Toaster } from 'react-hot-toast';
import { Workflow } from './components/Workflow';
import { ErrorPopup } from './components/ErrorPopup';
import { Analytics } from "@vercel/analytics/react";
import { useEffect } from 'react';
import { supabase } from './lib/supabase';
import { useStore } from './store/useStore';
import { UserMenu } from './components/UserMenu';
import { GalleryView } from './components/GalleryView';
import { GuidedTour } from './components/GuidedTour';
import { DataDictionaryModal } from './components/DataDictionaryModal';
import { Session, AuthChangeEvent } from '@supabase/supabase-js';
import { useTranslation } from 'react-i18next';

function App() {
  const { setUser, setSession, currentView, currentStep, language } = useStore();
  const { i18n } = useTranslation();

  useEffect(() => {
    if (i18n.language !== language) {
      i18n.changeLanguage(language);
    }
  }, [language, i18n]);

  useEffect(() => {
    // Check active sessions and sets the user
    supabase.auth.getSession().then((response: any) => {
      const session = response.data.session;
      setSession(session);
      setUser(session?.user ?? null);

      // If there is no authenticated session on load, purge any lingering IndexedDB pipeline state
      if (!session) {
        useStore.getState().reset();
      }
    });

    // Listen for changes on auth state (logged in, signed out, etc.)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event: AuthChangeEvent, session: Session | null) => {
        setSession(session);
        setUser(session?.user ?? null);

        // Wipe pipeline memory if they actively sign out
        if (event === 'SIGNED_OUT') {
          useStore.getState().reset();
        }
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  // Prevent accidental refresh if user has active data but isn't signed in
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // Direct access to state since the normal useStore hook gets frozen during unmounts
      const state = useStore.getState();

      // If there is no user logged in, but they have active work on the screen
      if (!state.user && state.sessionId) {
        // Stop the refresh and pop the browser's default warning dialog
        e.preventDefault();
        e.returnValue = '';

        // If the user chooses "Cancel" on the refresh warning, this timeout will execute
        // triggering the Auth Modal to prompt them to sign in.
        setTimeout(() => {
          useStore.getState().setIsAuthModalOpen(true);
        }, 100);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      <div className="flex-1 overflow-auto relative">
        {currentView === 'gallery' ? <GalleryView /> : <Workflow />}
        <ErrorPopup />
        <GuidedTour />
        <DataDictionaryModal />
        <Toaster
          position="bottom-right"
          toastOptions={{
            duration: 4000,
            style: {
              background: '#1e293b',
              color: '#f8fafc',
              padding: '16px 20px',
              borderRadius: '12px',
              fontSize: '16px',
              fontWeight: '500',
              boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.3), 0 4px 6px -2px rgba(0, 0, 0, 0.2)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
            },
            success: {
              duration: 3000,
              iconTheme: {
                primary: '#10b981',
                secondary: '#fff',
              },
            },
            error: {
              duration: 4000,
              iconTheme: {
                primary: '#ef4444',
                secondary: '#fff',
              },
            },
          }}
        />
        <Analytics />

        {/* Top-left logo, resizable based on screen size. Hidden on dashboard/report interfaces. */}
        {(currentView === 'workflow' && currentStep !== 5 && currentStep !== 6) && (
          <div className="fixed top-4 left-4 sm:top-6 sm:left-6 z-40">
            <img
              src="/logo.png"
              alt="Logo"
              className="w-24 sm:w-32 md:w-40 lg:w-48 xl:w-56 h-auto object-contain transition-all duration-300 pointer-events-none"
            />
          </div>
        )}

        {/* Absolute positioning to place it on top of every page layout */}
        <div className="fixed top-4 right-4 sm:top-6 sm:right-6 z-40">
          <UserMenu />
        </div>
      </div>
    </div>
  );
}

export default App;

