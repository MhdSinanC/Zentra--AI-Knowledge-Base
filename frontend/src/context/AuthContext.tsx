import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  deleteAccountRequest,
  fetchMeRequest,
  loginRequest,
  logoutRequest,
  registerRequest,
} from '../api/auth';
import {
  getStoredToken,
  setApiAuthFailureHandler,
  setStoredToken,
} from '../api/client';
import {
  createWorkspaceRequest,
  deleteWorkspaceRequest,
  fetchWorkspaces,
} from '../api/workspaces';
import type { AuthSessionResponse, AuthUser, WorkspaceSummary } from '../types/auth';

const WORKSPACE_STORAGE_KEY = 'zentra_active_workspace_id';

interface AuthContextValue {
  user: AuthUser | null;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  workspaceNotice: string | null;
  clearWorkspaceNotice: () => void;
  isLoading: boolean;
  login: (input: { email: string; password: string }) => Promise<void>;
  register: (input: {
    name: string;
    email: string;
    password: string;
    workspaceName?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  selectWorkspace: (workspaceId: string) => void;
  createWorkspace: (name: string) => Promise<WorkspaceSummary>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
  refreshWorkspaces: (options?: { minIntervalMs?: number }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() =>
    localStorage.getItem(WORKSPACE_STORAGE_KEY),
  );
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const workspacesRef = useRef<WorkspaceSummary[]>(workspaces);
  const activeWorkspaceIdRef = useRef<string | null>(activeWorkspaceId);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastRefreshAtRef = useRef<number>(0);

  workspacesRef.current = workspaces;
  activeWorkspaceIdRef.current = activeWorkspaceId;

  const clearWorkspaceNotice = useCallback(() => {
    setWorkspaceNotice(null);
  }, []);

  const syncWorkspaceSelection = useCallback(
    (list: WorkspaceSummary[], options?: { notifyChanges?: boolean }) => {
      if (options?.notifyChanges) {
        const prevList = workspacesRef.current;
        const previousActive = prevList.find(
          (ws) => ws.id === activeWorkspaceIdRef.current,
        );
        if (previousActive && !list.some((ws) => ws.id === previousActive.id)) {
          const fallback = list[0];
          setWorkspaceNotice(
            fallback
              ? `Your access to "${previousActive.name}" was removed. Switched to "${fallback.name}".`
              : `Your access to "${previousActive.name}" was removed.`,
          );
        } else {
          const added = list.filter(
            (ws) => !prevList.some((prev) => prev.id === ws.id),
          );
          if (added.length === 1) {
            setWorkspaceNotice(`You were added to workspace "${added[0].name}".`);
          } else if (added.length > 1) {
            setWorkspaceNotice(
              `You were added to ${added.length} new workspaces.`,
            );
          }
        }
      }

      workspacesRef.current = list;
      setWorkspaces(list);
      setActiveWorkspaceId((prev) => {
        const stillValid = prev && list.some((ws) => ws.id === prev);
        const nextId = stillValid ? prev : (list[0]?.id ?? null);
        activeWorkspaceIdRef.current = nextId;
        if (nextId) {
          localStorage.setItem(WORKSPACE_STORAGE_KEY, nextId);
        } else {
          localStorage.removeItem(WORKSPACE_STORAGE_KEY);
        }
        return nextId;
      });
    },
    [],
  );

  const applySession = useCallback(
    (session: AuthSessionResponse) => {
      setStoredToken(session.token);
      setUser(session.user);
      setWorkspaceNotice(null);
      syncWorkspaceSelection(session.workspaces);
    },
    [syncWorkspaceSelection],
  );

  const clearSession = useCallback(() => {
    setStoredToken(null);
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceId(null);
    setWorkspaceNotice(null);
    workspacesRef.current = [];
    activeWorkspaceIdRef.current = null;
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    fetchMeRequest()
      .then((data) => {
        if (cancelled) return;
        setUser(data.user);
        syncWorkspaceSelection(data.workspaces);
      })
      .catch(() => {
        if (cancelled) return;
        clearSession();
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clearSession, syncWorkspaceSelection]);

  const login = useCallback(
    async (input: { email: string; password: string }) => {
      const session = await loginRequest(input);
      applySession(session);
    },
    [applySession],
  );

  const register = useCallback(
    async (input: {
      name: string;
      email: string;
      password: string;
      workspaceName?: string;
    }) => {
      const session = await registerRequest(input);
      applySession(session);
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await logoutRequest();
      }
    } catch {
      // Clear local session even if server logout call fails
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const deleteAccount = useCallback(async () => {
    await deleteAccountRequest();
    clearSession();
  }, [clearSession]);

  const selectWorkspace = useCallback((workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    activeWorkspaceIdRef.current = workspaceId;
    localStorage.setItem(WORKSPACE_STORAGE_KEY, workspaceId);
    setWorkspaceNotice(null);
  }, []);

  const refreshWorkspaces = useCallback(
    async (options?: { minIntervalMs?: number }) => {
      if (
        options?.minIntervalMs &&
        Date.now() - lastRefreshAtRef.current < options.minIntervalMs
      ) {
        return;
      }

      if (refreshInFlightRef.current) {
        return refreshInFlightRef.current;
      }

      const request = (async () => {
        const data = await fetchWorkspaces();
        lastRefreshAtRef.current = Date.now();
        syncWorkspaceSelection(data.workspaces, { notifyChanges: true });
      })().finally(() => {
        refreshInFlightRef.current = null;
      });

      refreshInFlightRef.current = request;
      return request;
    },
    [syncWorkspaceSelection],
  );

  useEffect(() => {
    setApiAuthFailureHandler((event) => {
      if (event.status === 401) {
        const isCredentialCheck =
          event.path.startsWith('/api/auth/login') ||
          event.path.startsWith('/api/auth/register');
        if (!isCredentialCheck && getStoredToken()) {
          clearSession();
        }
        return;
      }

      if (event.status === 403 && event.code === 'FORBIDDEN') {
        void refreshWorkspaces({ minIntervalMs: 1500 }).catch(() => undefined);
      }
    });

    return () => {
      setApiAuthFailureHandler(null);
    };
  }, [clearSession, refreshWorkspaces]);

  useEffect(() => {
    if (!user) return;

    function syncOnTabFocus() {
      if (document.visibilityState === 'hidden') return;
      void refreshWorkspaces({ minIntervalMs: 2000 }).catch(() => undefined);
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void refreshWorkspaces({ minIntervalMs: 14000 }).catch(() => undefined);
    }, 15000);

    window.addEventListener('focus', syncOnTabFocus);
    document.addEventListener('visibilitychange', syncOnTabFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncOnTabFocus);
      document.removeEventListener('visibilitychange', syncOnTabFocus);
    };
  }, [user, refreshWorkspaces]);

  const createWorkspace = useCallback(
    async (name: string) => {
      const { workspace } = await createWorkspaceRequest(name);
      setWorkspaces((prev) => {
        const next = [...prev, workspace];
        workspacesRef.current = next;
        return next;
      });
      selectWorkspace(workspace.id);
      return workspace;
    },
    [selectWorkspace],
  );

  const deleteWorkspace = useCallback(
    async (workspaceId: string) => {
      await deleteWorkspaceRequest(workspaceId);
      const remaining = workspaces.filter((ws) => ws.id !== workspaceId);
      syncWorkspaceSelection(remaining);
    },
    [workspaces, syncWorkspaceSelection],
  );

  const activeWorkspace = useMemo(
    () => workspaces.find((ws) => ws.id === activeWorkspaceId) ?? workspaces[0] ?? null,
    [workspaces, activeWorkspaceId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      workspaces,
      activeWorkspace,
      workspaceNotice,
      clearWorkspaceNotice,
      isLoading,
      login,
      register,
      logout,
      deleteAccount,
      selectWorkspace,
      createWorkspace,
      deleteWorkspace,
      refreshWorkspaces,
    }),
    [
      user,
      workspaces,
      activeWorkspace,
      workspaceNotice,
      clearWorkspaceNotice,
      isLoading,
      login,
      register,
      logout,
      deleteAccount,
      selectWorkspace,
      createWorkspace,
      deleteWorkspace,
      refreshWorkspaces,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
