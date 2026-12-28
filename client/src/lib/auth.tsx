import { createContext, useContext, useEffect, useCallback, useState, ReactNode } from 'react';
import { api, getConfig, PublicConfig } from '../api';
import { ConnectionDTO } from '@shipit/shared';

export interface User {
  id: string;
  email: string | null;
  name: string | null;
  avatarUrl: string | null;
  planId: string;
}

export interface MeData {
  user: User | null;
  connections: ConnectionDTO[];
  usage: { month: string; creditsUsed: number; platformTokens: number } | null;
  subscription: { planId: string; status: string; membershipId: string | null } | null;
}

interface AuthContextValue {
  config: PublicConfig | null;
  user: User | null;
  me: MeData | null;
  loading: boolean;
  signInMock: () => Promise<void>;
  signInMagicLink: (email: string) => Promise<void>;
  signInSupabase: () => Promise<void>; // GitHub OAuth via Supabase
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [me, setMe] = useState<MeData | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<MeData>('/api/me');
      setMe(data);
    } catch (e: any) {
      if (e?.status === 401) {
        setMe({ user: null, connections: [], usage: null, subscription: null });
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const cfg = await getConfig();
        setConfig(cfg);
      } catch {
        setConfig(null);
      }
      await refresh();
      setLoading(false);
    })();
  }, [refresh]);

  const signInMock = useCallback(async () => {
    await api('/api/auth/session', { method: 'POST', body: { provider: 'mock', label: 'Test User' } });
    await refresh();
  }, [refresh]);

  const signInMagicLink = useCallback(async (email: string) => {
    if (!config) throw new Error('Config not loaded');
    // Supabase magic link happens in the browser via supabase-js when
    // AUTH_PROVIDER=supabase. In mock mode we fall back to the test user.
    if (config.authProvider === 'mock') {
      await signInMock();
      return;
    }
    throw new Error('Supabase magic link requires a Supabase browser client (wired in a later phase).');
  }, [config, signInMock]);

  const signInSupabase = useCallback(async () => {
    if (!config) throw new Error('Config not loaded');
    if (config.authProvider === 'mock') {
      await signInMock();
      return;
    }
    throw new Error('Supabase GitHub OAuth requires the browser Supabase client (wired in a later phase).');
  }, [config, signInMock]);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    setMe({ user: null, connections: [], usage: null, subscription: null });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        config,
        user: me?.user ?? null,
        me,
        loading,
        signInMock,
        signInMagicLink,
        signInSupabase,
        logout,
        refresh,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}