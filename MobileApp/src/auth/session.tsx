import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { exchangeGoogleCredential, refreshMobileSession } from "./api";
import {
  clearAuthState,
  getCachedSession,
  type StoredMobileSession,
} from "./storage";

type AuthContextValue = {
  session: StoredMobileSession | null;
  isLoading: boolean;
  isSigningIn: boolean;
  error: string | null;
  signInWithCredential: (credential: string) => Promise<void>;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<StoredMobileSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      try {
        const cached = await getCachedSession();
        if (active && cached) {
          setSession(cached);
        }

        const fresh = await refreshMobileSession();
        if (active) {
          setSession(fresh);
        }
      } catch {
        // Keep cached session on transient network failure; 401 already cleared it.
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const signInWithCredential = useCallback(async (credential: string) => {
    setIsSigningIn(true);
    setError(null);
    try {
      const nextSession = await exchangeGoogleCredential(credential);
      setSession(nextSession);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to sign in with Google";
      setError(message);
      throw err;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const fresh = await refreshMobileSession();
      setSession(fresh);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to refresh session";
      setError(message);
    }
  }, []);

  const signOut = useCallback(async () => {
    setError(null);
    await clearAuthState();
    setSession(null);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isLoading,
      isSigningIn,
      error,
      signInWithCredential,
      refreshSession,
      signOut,
      clearError,
    }),
    [
      session,
      isLoading,
      isSigningIn,
      error,
      signInWithCredential,
      refreshSession,
      signOut,
      clearError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}
