import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, apiClient } from './api';
import type { MeResponse } from './types';

interface AuthContextValue {
  me: MeResponse | null;
  loading: boolean;
  refresh: () => Promise<MeResponse | null>;
  setMe: (me: MeResponse | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = async (): Promise<MeResponse | null> => {
    try {
      const result = await api<MeResponse>('/auth/me');
      setMe(result);
      return result;
    } catch {
      setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    const onUnauthorized = () => setMe(null);
    window.addEventListener('sitewatch:unauthorized', onUnauthorized);
    return () => window.removeEventListener('sitewatch:unauthorized', onUnauthorized);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      me,
      loading,
      refresh,
      setMe,
      logout: async () => {
        try {
          await apiClient.post('/auth/logout');
        } finally {
          setMe(null);
        }
      },
    }),
    [me, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
