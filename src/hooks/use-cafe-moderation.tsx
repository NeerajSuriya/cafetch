import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { api, type CafeUser, type ReportReason } from '@/api/client';

type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

type ModerationContext = {
  user: CafeUser | null;
  authStatus: AuthStatus;
  hiddenIds: readonly string[];
  hiddenLoading: boolean;
  hiddenError: string | null;
  isHidden: (id: string) => boolean;
  signIn: (username: string, password: string, createAccount: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  refreshHiddenCafes: () => Promise<void>;
  hideCafe: (id: string) => Promise<void>;
  unhideCafe: (id: string) => Promise<void>;
  reportCafe: (id: string, reason: ReportReason, details?: string) => Promise<void>;
};

const Context = createContext<ModerationContext | null>(null);

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function CafeModerationProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<CafeUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [hiddenLoading, setHiddenLoading] = useState(false);
  const [hiddenError, setHiddenError] = useState<string | null>(null);

  const refreshHiddenCafes = useCallback(async () => {
    setHiddenLoading(true);
    setHiddenError(null);
    try {
      const hidden = await api.listHiddenCafeIds();
      setHiddenIds(new Set(hidden.data));
    } catch (error) {
      const message = errorMessage(error, 'Unable to load hidden cafés.');
      setHiddenError(message);
      throw error;
    } finally {
      setHiddenLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void api.me().then(async ({ data }) => {
      if (!active) return;
      setUser(data.user);
      setAuthStatus('signed-in');
      try {
        await refreshHiddenCafes();
      } catch {}
    }).catch(() => {
      if (!active) return;
      setUser(null);
      setHiddenIds(new Set());
      setAuthStatus('signed-out');
    });
    return () => { active = false; };
  }, [refreshHiddenCafes]);

  const signIn = useCallback(async (username: string, password: string, createAccount: boolean) => {
    const result = createAccount ? await api.register(username, password) : await api.login(username, password);
    setUser(result.user);
    setAuthStatus('signed-in');
    try {
      await refreshHiddenCafes();
    } catch {}
  }, [refreshHiddenCafes]);

  const signOut = useCallback(async () => {
    await api.logout();
    setUser(null);
    setHiddenIds(new Set());
    setHiddenError(null);
    setAuthStatus('signed-out');
  }, []);

  const hideCafe = useCallback(async (id: string) => {
    await api.hideCafe(id);
    setHiddenError(null);
    setHiddenIds((current) => new Set([id, ...current]));
  }, []);

  const unhideCafe = useCallback(async (id: string) => {
    await api.unhideCafe(id);
    setHiddenError(null);
    setHiddenIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const reportCafe = useCallback((id: string, reason: ReportReason, details?: string) => api.reportCafe(id, reason, details).then(() => undefined), []);

  const value = useMemo(() => ({
    user,
    authStatus,
    hiddenIds: [...hiddenIds],
    hiddenLoading,
    hiddenError,
    isHidden: (id: string) => hiddenIds.has(id),
    signIn,
    signOut,
    refreshHiddenCafes,
    hideCafe,
    unhideCafe,
    reportCafe,
  }), [user, authStatus, hiddenIds, hiddenLoading, hiddenError, signIn, signOut, refreshHiddenCafes, hideCafe, unhideCafe, reportCafe]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useCafeModeration() {
  const context = useContext(Context);
  if (!context) throw new Error('useCafeModeration must be used inside CafeModerationProvider');
  return context;
}
