import { Toaster } from 'react-hot-toast';
import { Workflow } from './components/Workflow';
import { ErrorPopup } from './components/ErrorPopup';
import { Analytics } from "@vercel/analytics/react";
import { useEffect } from 'react';
import { supabase } from './lib/supabase';
import { useStore } from './store/useStore';
import { UserMenu } from './components/UserMenu';
import { Session, AuthChangeEvent } from '@supabase/supabase-js';

function App() {
  const { setUser, setSession } = useStore();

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
    <>
      <Workflow />
      <ErrorPopup />
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: '#363636',
            color: '#fff',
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
      <div className="fixed top-6 right-6 z-50">
        <UserMenu />
      </div>
    </>
  );
}

export default App;

