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
import { Session, AuthChangeEvent } from '@supabase/supabase-js';

function App() {
  const { setUser, setSession, currentView } = useStore();

  useEffect(() => {
    // Check active sessions and sets the user
    supabase.auth.getSession().then((response: any) => {
      const session = response.data.session;
      setSession(session);
      setUser(session?.user ?? null);
    });

    // Listen for changes on auth state (logged in, signed out, etc.)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event: AuthChangeEvent, session: Session | null) => {
        setSession(session);
        setUser(session?.user ?? null);
      }
    );

    return () => subscription.unsubscribe();
  }, []);

  return (
    <div className="flex h-screen overflow-hidden bg-gray-50">
      <div className="flex-1 overflow-auto relative">
        {currentView === 'gallery' ? <GalleryView /> : <Workflow />}
        <ErrorPopup />
        <GuidedTour />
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

        {/* Absolute positioning to place it on top of every page layout */}
        <div className="fixed top-6 right-6 z-40">
          <UserMenu />
        </div>
      </div>
    </div>
  );
}

export default App;

