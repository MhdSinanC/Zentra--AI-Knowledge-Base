import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
import { getStoredToken, setStoredToken } from '../api/client';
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
  refreshWorkspaces: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() =>
    localStorage.getItem(WORKSPACE_STORAGE_KEY),
  );
  const [isLoading, setIsLoading] = useState<boolean>(() => Boolean(getStoredToken()));

  const syncWorkspaceSelection = useCallback((list: WorkspaceSummary[]) => {
    setWorkspaces(list);
    setActiveWorkspaceId((prev) => {
      const stillValid = prev && list.some((ws) => ws.id === prev);
      const nextId = stillValid ? prev : (list[0]?.id ?? null);
      if (nextId) {
        localStorage.setItem(WORKSPACE_STORAGE_KEY, nextId);
      } else {
        localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      }
      return nextId;
    });
  }, []);

  const applySession = useCallback(
    (session: AuthSessionResponse) => {
      setStoredToken(session.token);
      setUser(session.user);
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
    localStorage.setItem(WORKSPACE_STORAGE_KEY, workspaceId);
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    const data = await fetchWorkspaces();
    syncWorkspaceSelection(data.workspaces);
  }, [syncWorkspaceSelection]);

  const createWorkspace = useCallback(
    async (name: string) => {
      const { workspace } = await createWorkspaceRequest(name);
      setWorkspaces((prev) => [...prev, workspace]);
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
