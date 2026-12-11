import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { fetchHealth } from '../api/health';
import {
  addWorkspaceMemberRequest,
  fetchWorkspaceMembers,
  removeWorkspaceMemberRequest,
} from '../api/workspaces';
import { useAuth } from '../context/AuthContext';
import type { HealthResponse } from '../types/api';
import type { WorkspaceMemberInfo } from '../types/auth';
import { ChatPanel } from './ChatPanel';
import { DocumentManager } from './DocumentManager';
import { ZentraLogo } from './ZentraLogo';

type DashboardTab = 'chat' | 'documents' | 'members';

export function WorkspaceDashboard() {
  const {
    user,
    workspaces,
    activeWorkspace,
    workspaceNotice,
    clearWorkspaceNotice,
    selectWorkspace,
    createWorkspace,
    deleteWorkspace,
    refreshWorkspaces,
    logout,
    deleteAccount,
  } = useAuth();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('chat');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);

  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const [confirmDeleteWorkspace, setConfirmDeleteWorkspace] = useState(false);
  const [deletingWorkspace, setDeletingWorkspace] = useState(false);

  const [members, setMembers] = useState<WorkspaceMemberInfo[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'admin' | 'member'>('member');
  const [addingMember, setAddingMember] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then(setHealth)
      .catch(() => setHealth(null));
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) {
      setConfirmDeleteAccount(false);
      setDeleteAccountError(null);
      return;
    }

    function handleClickOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setProfileMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [profileMenuOpen]);

  const loadMembers = useCallback(async () => {
    if (!activeWorkspace) {
      setMembers([]);
      return;
    }
    setLoadingMembers(true);
    setError(null);
    try {
      const data = await fetchWorkspaceMembers(activeWorkspace.id);
      setMembers(data.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members');
    } finally {
      setLoadingMembers(false);
    }
  }, [activeWorkspace]);

  useEffect(() => {
    setConfirmDeleteWorkspace(false);
    void loadMembers();
  }, [loadMembers]);

  async function handleCreateWorkspace(e: FormEvent) {
    e.preventDefault();
    if (!newWorkspaceName.trim()) return;

    setCreatingWorkspace(true);
    setError(null);
    try {
      await createWorkspace(newWorkspaceName.trim());
      setNewWorkspaceName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace');
    } finally {
      setCreatingWorkspace(false);
    }
  }

  async function handleAddMember(e: FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || !memberEmail.trim()) return;

    setAddingMember(true);
    setError(null);
    try {
      const { member } = await addWorkspaceMemberRequest(activeWorkspace.id, {
        email: memberEmail.trim(),
        role: memberRole,
      });
      setMembers((prev) => [...prev, member]);
      setMemberEmail('');
      setMemberRole('member');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member');
    } finally {
      setAddingMember(false);
    }
  }

  async function handleRemoveMember(targetUserId: string) {
    if (!activeWorkspace) return;
    setError(null);
    try {
      await removeWorkspaceMemberRequest(activeWorkspace.id, targetUserId);
      setMembers((prev) => prev.filter((m) => m.userId !== targetUserId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  }

  const canManageMembers =
    activeWorkspace?.role === 'owner' || activeWorkspace?.role === 'admin';

  const userInitial = (user?.name?.trim()[0] ?? 'U').toUpperCase();

  return (
    <div className="h-dvh flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      {/* 3-Column Header: Keeps Tabs Dead-Center Across All Screen Sizes */}
      <header className="relative z-30 shrink-0 border-b border-slate-800/80 bg-slate-950/95 backdrop-blur px-3 sm:px-5 h-14 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        {/* Left: Mobile Hamburger + Brand + Desktop Workspace Switcher */}
        <div className="justify-self-start flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen((v) => {
                const next = !v;
                if (next) {
                  void refreshWorkspaces({ minIntervalMs: 2000 }).catch(
                    () => undefined,
                  );
                }
                return next;
              });
            }}
            aria-label="Open navigation menu"
            className="md:hidden inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-300 hover:text-white shrink-0"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path
                d="M4 7h16M4 12h16M4 17h10"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <ZentraLogo size={30} />
            <span className="hidden sm:inline text-sm font-semibold tracking-tight text-white">
              Zentra
            </span>
          </div>

          {activeWorkspace && (
            <select
              aria-label="Active workspace"
              value={activeWorkspace.id}
              onFocus={() => {
                void refreshWorkspaces({ minIntervalMs: 2000 }).catch(
                  () => undefined,
                );
              }}
              onMouseDown={() => {
                void refreshWorkspaces({ minIntervalMs: 2000 }).catch(
                  () => undefined,
                );
              }}
              onChange={(e) => selectWorkspace(e.target.value)}
              className="hidden md:block max-w-[190px] lg:max-w-[230px] truncate rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs sm:text-sm text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({ws.role})
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Center: Dead-Center Navigation Tabs */}
        <nav className="justify-self-center flex items-center rounded-xl border border-slate-800/90 bg-slate-900/80 p-0.5 shrink-0">
          {(
            [
              { id: 'chat', label: 'Chat' },
              { id: 'documents', label: 'Documents' },
              { id: 'members', label: 'Team' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setMobileMenuOpen(false);
                void refreshWorkspaces({ minIntervalMs: 2000 }).catch(
                  () => undefined,
                );
              }}
              className={`rounded-lg px-2.5 sm:px-3.5 py-1 text-xs sm:text-sm font-medium transition ${
                activeTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* Right: Active Model Pill + Profile Avatar Menu */}
        <div className="justify-self-end flex items-center gap-2.5 shrink-0">
          {health && (
            <span className="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] font-mono text-slate-300">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health.status === 'ok' ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {health.providers.llmModel ?? health.providers.llm}
            </span>
          )}

          <div ref={profileRef} className="relative">
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              aria-expanded={profileMenuOpen}
              aria-label="Account menu"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-600/25 text-xs font-semibold text-indigo-200 ring-1 ring-indigo-500/40 transition hover:bg-indigo-600/40"
            >
              {userInitial}
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-2xl border border-slate-800 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-xl z-50">
                <div className="border-b border-slate-800 pb-3">
                  <p className="truncate text-sm font-semibold text-white">
                    {user?.name}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {user?.email}
                  </p>
                  {activeWorkspace && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-2 py-0.5 text-[11px] text-indigo-300">
                      <span className="truncate max-w-[140px]">
                        {activeWorkspace.name}
                      </span>
                      <span className="text-slate-500">•</span>
                      <span className="uppercase">{activeWorkspace.role}</span>
                    </p>
                  )}
                </div>

                {health && (
                  <div className="border-b border-slate-800 py-2.5 flex items-center justify-between text-[11px] text-slate-400 lg:hidden">
                    <span>Model</span>
                    <span className="font-mono text-slate-200">
                      {health.providers.llmModel ?? health.providers.llm}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    void logout();
                  }}
                  className="mt-2 w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-200 transition hover:bg-slate-800/80"
                >
                  Logout
                </button>

                <div className="mt-2 border-t border-slate-800 pt-2">
                  {!confirmDeleteAccount ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteAccountError(null);
                        setConfirmDeleteAccount(true);
                      }}
                      className="w-full rounded-xl px-3 py-2 text-left text-xs font-medium text-rose-400 transition hover:bg-rose-500/10"
                    >
                      Delete Account
                    </button>
                  ) : (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5">
                      <p className="text-[11px] leading-relaxed text-rose-200">
                        Permanently delete your account, your workspaces, their documents,
                        and remove all members from them?
                      </p>
                      {deleteAccountError && (
                        <p className="mt-1.5 text-[11px] text-rose-300">
                          {deleteAccountError}
                        </p>
                      )}
                      <div className="mt-2.5 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deletingAccount}
                          onClick={async () => {
                            setDeletingAccount(true);
                            setDeleteAccountError(null);
                            try {
                              await deleteAccount();
                              setProfileMenuOpen(false);
                            } catch (err) {
                              setDeleteAccountError(
                                err instanceof Error
                                  ? err.message
                                  : 'Failed to delete account',
                              );
                            } finally {
                              setDeletingAccount(false);
                            }
                          }}
                          className="flex-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:bg-rose-500 disabled:opacity-50"
                        >
                          {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingAccount}
                          onClick={() => {
                            setConfirmDeleteAccount(false);
                            setDeleteAccountError(null);
                          }}
                          className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Workspace Switcher Drawer (for Documents & Team tabs) */}
      {mobileMenuOpen && activeTab !== 'chat' && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
          />
          <aside className="fixed inset-y-0 left-0 w-72 border-r border-slate-800 bg-slate-900/95 p-4 flex flex-col gap-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ZentraLogo size={26} />
                <span className="text-sm font-semibold text-white">
                  Workspaces
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="space-y-1.5 overflow-y-auto">
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    selectWorkspace(ws.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-xs transition ${
                    activeWorkspace?.id === ws.id
                      ? 'bg-indigo-600/20 text-indigo-100 ring-1 ring-indigo-500/40'
                      : 'text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <span className="truncate font-medium">{ws.name}</span>
                  <span className="shrink-0 uppercase text-[10px] text-indigo-300">
                    {ws.role}
                  </span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      )}

      {workspaceNotice && (
        <div className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>{workspaceNotice}</span>
          <button
            type="button"
            onClick={clearWorkspaceNotice}
            aria-label="Dismiss notice"
            className="shrink-0 rounded-md px-1.5 py-0.5 text-amber-300 hover:bg-amber-500/20 hover:text-amber-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 flex flex-col">
        {activeWorkspace && activeTab === 'chat' && (
          <ChatPanel
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.name}
            workspaces={workspaces}
            onSelectWorkspace={selectWorkspace}
            activeModelLabel={
              health?.providers.llmModel ?? health?.providers.llm
            }
            sidebarOpen={mobileMenuOpen}
            onCloseSidebar={() => setMobileMenuOpen(false)}
          />
        )}

        {activeWorkspace && activeTab === 'documents' && (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="mx-auto max-w-4xl">
              <DocumentManager
                workspaceId={activeWorkspace.id}
                workspaceName={activeWorkspace.name}
                userRole={activeWorkspace.role}
                activeEmbeddingModel={health?.providers.embeddingModel}
              />
            </div>
          </div>
        )}

        {activeTab === 'members' && (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="mx-auto max-w-4xl space-y-6">
              {error && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
                  {error}
                </div>
              )}

              <div className="grid gap-6 md:grid-cols-3">
                {/* Create Workspace */}
                <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
                  <h2 className="text-base font-semibold text-white">
                    New Workspace
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    Each workspace isolates documents, vectors, and chat history.
                  </p>
                  <form
                    onSubmit={handleCreateWorkspace}
                    className="mt-4 space-y-3"
                  >
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={newWorkspaceName}
                      onChange={(e) => setNewWorkspaceName(e.target.value)}
                      placeholder="HR Policies Team"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={creatingWorkspace}
                      className="w-full rounded-lg bg-indigo-600 py-2 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                    >
                      {creatingWorkspace ? 'Creating...' : 'Create Workspace'}
                    </button>
                  </form>

                  {activeWorkspace && (
                    <div className="mt-6 border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-2">
                      <p>
                        Active slug:{' '}
                        <span className="font-mono text-slate-300">
                          {activeWorkspace.slug}
                        </span>
                      </p>
                      <p>
                        Your role:{' '}
                        <span className="font-semibold uppercase text-indigo-300">
                          {activeWorkspace.role}
                        </span>
                      </p>

                      {activeWorkspace.isDefault ? (
                        <p className="pt-1 text-[11px] text-slate-500">
                          Default workspace (protected)
                        </p>
                      ) : (
                        activeWorkspace.role === 'owner' &&
                        workspaces.length > 1 && (
                          <div className="pt-2">
                            {confirmDeleteWorkspace ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={deletingWorkspace}
                                  onClick={async () => {
                                    setDeletingWorkspace(true);
                                    setError(null);
                                    try {
                                      await deleteWorkspace(activeWorkspace.id);
                                      setConfirmDeleteWorkspace(false);
                                    } catch (err) {
                                      setError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to delete workspace',
                                      );
                                    } finally {
                                      setDeletingWorkspace(false);
                                    }
                                  }}
                                  className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
                                >
                                  {deletingWorkspace
                                    ? 'Deleting...'
                                    : 'Confirm Delete'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingWorkspace}
                                  onClick={() => setConfirmDeleteWorkspace(false)}
                                  className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteWorkspace(true)}
                                className="text-xs font-medium text-rose-400 hover:text-rose-300"
                              >
                                Delete Workspace
                              </button>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  )}
                </section>

                {/* Workspace Members */}
                <section className="md:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      Workspace Members
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      {activeWorkspace
                        ? `People with access to "${activeWorkspace.name}"`
                        : 'Select a workspace'}
                    </p>
                  </div>

                  {canManageMembers && activeWorkspace && (
                    <form
                      onSubmit={handleAddMember}
                      className="mt-4 flex flex-wrap gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                    >
                      <input
                        type="email"
                        required
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        placeholder="Registered user email"
                        className="flex-1 min-w-44 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                      />
                      <select
                        value={memberRole}
                        onChange={(e) =>
                          setMemberRole(e.target.value as 'admin' | 'member')
                        }
                        className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none"
                      >
                        <option value="member">member</option>
                        {activeWorkspace.role === 'owner' && (
                          <option value="admin">admin</option>
                        )}
                      </select>
                      <button
                        type="submit"
                        disabled={addingMember}
                        className="rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {addingMember ? 'Adding...' : 'Add Member'}
                      </button>
                    </form>
                  )}

                  <div className="mt-4 divide-y divide-slate-800">
                    {loadingMembers ? (
                      <p className="py-4 text-sm text-slate-400">
                        Loading members...
                      </p>
                    ) : members.length === 0 ? (
                      <p className="py-4 text-sm text-slate-400">
                        No members found.
                      </p>
                    ) : (
                      members.map((m) => (
                        <div
                          key={m.userId}
                          className="flex items-center justify-between py-3 gap-4"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-white">
                              {m.name}{' '}
                              {m.userId === user?.id && (
                                <span className="text-xs text-slate-500">
                                  (you)
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-slate-400">
                              {m.email}
                            </p>
                          </div>

                          <div className="flex items-center gap-3 shrink-0">
                            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
                              {m.role}
                            </span>

                            {m.userId !== user?.id &&
                              (activeWorkspace?.role === 'owner' ||
                                (activeWorkspace?.role === 'admin' &&
                                  m.role === 'member')) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleRemoveMember(m.userId)
                                  }
                                  className="text-xs text-rose-400 hover:text-rose-300"
                                >
                                  Remove
                                </button>
                              )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
