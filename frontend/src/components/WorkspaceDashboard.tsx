import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
import { SemanticSearchPanel } from './SemanticSearchPanel';

type DashboardTab = 'chat' | 'documents' | 'members';

export function WorkspaceDashboard() {
  const {
    user,
    workspaces,
    activeWorkspace,
    selectWorkspace,
    createWorkspace,
    logout,
  } = useAuth();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('chat');
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);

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

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-4">
            <span className="text-lg font-bold tracking-tight text-white">
              Zentra
            </span>
            {activeWorkspace && (
              <select
                aria-label="Active workspace"
                value={activeWorkspace.id}
                onChange={(e) => selectWorkspace(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name} ({ws.role})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-4">
            {health && (
              <div className="hidden md:flex items-center gap-2">
                <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs font-mono text-indigo-300">
                  {health.providers.llm}/{health.providers.llmModel ?? ''}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                    health.status === 'ok'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      health.status === 'ok' ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  {health.status === 'ok' ? 'DB + pgvector' : 'DB degraded'}
                </span>
              </div>
            )}

            <div className="text-right">
              <p className="text-sm font-medium text-white">{user?.name}</p>
              <p className="text-xs text-slate-400">{user?.email}</p>
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            {error}
          </div>
        )}

        <nav className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {(
            [
              { id: 'chat', label: 'AI Chat' },
              { id: 'documents', label: 'Documents & Search' },
              { id: 'members', label: 'Workspaces & Members' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {activeWorkspace && activeTab === 'chat' && (
          <ChatPanel
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.name}
          />
        )}

        {activeWorkspace && activeTab === 'documents' && (
          <div className="space-y-6">
            <DocumentManager
              workspaceId={activeWorkspace.id}
              workspaceName={activeWorkspace.name}
              userRole={activeWorkspace.role}
              activeEmbeddingModel={health?.providers.embeddingModel}
            />
            <SemanticSearchPanel
              workspaceId={activeWorkspace.id}
              workspaceName={activeWorkspace.name}
            />
          </div>
        )}

        {activeTab === 'members' && (
          <div className="grid gap-6 md:grid-cols-3">
            {/* Create Workspace */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
              <h2 className="text-base font-semibold text-white">New Workspace</h2>
              <p className="mt-1 text-xs text-slate-400">
                Each workspace isolates documents, vectors, and chat history.
              </p>
              <form onSubmit={handleCreateWorkspace} className="mt-4 space-y-3">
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
                <div className="mt-6 border-t border-slate-800 pt-4 text-xs text-slate-400 space-y-1">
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
                </div>
              )}
            </section>

            {/* Workspace Members */}
            <section className="md:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
              <div className="flex items-center justify-between">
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
                    className="flex-1 min-w-48 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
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
                  <p className="py-4 text-sm text-slate-400">Loading members...</p>
                ) : members.length === 0 ? (
                  <p className="py-4 text-sm text-slate-400">No members found.</p>
                ) : (
                  members.map((m) => (
                    <div
                      key={m.userId}
                      className="flex items-center justify-between py-3 gap-4"
                    >
                      <div>
                        <p className="text-sm font-medium text-white">
                          {m.name}{' '}
                          {m.userId === user?.id && (
                            <span className="text-xs text-slate-500">(you)</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-400">{m.email}</p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-indigo-300">
                          {m.role}
                        </span>

                        {canManageMembers &&
                          (m.role !== 'owner' || activeWorkspace?.role === 'owner') && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveMember(m.userId)}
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
        )}
      </main>
    </div>
  );
}
