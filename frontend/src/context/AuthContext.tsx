import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiRequest, setCsrfToken } from '../lib/apiClient';
import type { User } from '../types/api';

interface AuthState {
  user: User | null;
  loading: boolean;
  expiresAt: string | null;
  login: (email: string, password: string) => Promise<User>;
  register: (email: string, displayName: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiRequest<
        | { authenticated: false; user: null }
        | { authenticated: true; user: User; csrfToken: string; expiresAt: string }
      >('/api/auth/session');
      if (!res.authenticated) {
        setUser(null);
        setExpiresAt(null);
        setCsrfToken(null);
        return;
      }
      setUser(res.user);
      setExpiresAt(res.expiresAt);
      setCsrfToken(res.csrfToken);
    } catch {
      setUser(null);
      setExpiresAt(null);
      setCsrfToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ user: User; csrfToken: string; expiresAt: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
    );
    setCsrfToken(res.csrfToken);
    setUser(res.user);
    setExpiresAt(res.expiresAt);
    return res.user;
  }, []);

  const register = useCallback(async (email: string, displayName: string, password: string) => {
    await apiRequest<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, displayName, password }),
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setExpiresAt(null);
      setCsrfToken(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, expiresAt, login, register, logout, refreshSession }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
