import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

import { AuthError, fetchMe, refreshTokens, signInWithPassword, type Employee, type Tokens } from '@/lib/auth-api';

type SessionValue = {
  /** The signed-in employee, or null when signed out. */
  employee: Employee | null;
  /** Sign in with email and password; throws AuthError with a message to show. */
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  /** A valid ID token for calling /api/mobile/* (refreshed when close to expiry). */
  getIdToken: () => Promise<string>;
};

const SessionContext = createContext<SessionValue | null>(null);

/**
 * Holds the signed-in employee and their Firebase tokens.
 *
 * The session is kept in memory only, so closing the app signs the person out.
 * Keeping people signed in across restarts needs secure storage on the device
 * (for example expo-secure-store), which is not installed yet.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [employee, setEmployee] = useState<Employee | null>(null);
  const tokens = useRef<Tokens | null>(null);

  const signIn = useCallback(async (email: string, password: string) => {
    const t = await signInWithPassword(email, password);
    const me = await fetchMe(t.idToken);
    tokens.current = t;
    setEmployee(me);
  }, []);

  const signOut = useCallback(() => {
    tokens.current = null;
    setEmployee(null);
  }, []);

  const getIdToken = useCallback(async () => {
    const t = tokens.current;
    if (!t) throw new AuthError('Please sign in again.', 'signed-out');
    if (t.expiresAt - Date.now() > 60_000) return t.idToken;
    try {
      tokens.current = await refreshTokens(t.refreshToken);
      return tokens.current.idToken;
    } catch (e) {
      tokens.current = null;
      setEmployee(null);
      throw e;
    }
  }, []);

  const value = useMemo(() => ({ employee, signIn, signOut, getIdToken }), [employee, signIn, signOut, getIdToken]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error('useSession must be used inside <SessionProvider>.');
  return v;
}
