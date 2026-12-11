import type { WorkspaceMemberInfo, WorkspaceSummary } from '../types/auth';
import { apiFetch } from './client';

export function fetchWorkspaces(): Promise<{ workspaces: WorkspaceSummary[] }> {
  return apiFetch('/api/workspaces');
}

export function createWorkspaceRequest(
  name: string,
): Promise<{ workspace: WorkspaceSummary }> {
  return apiFetch('/api/workspaces', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function deleteWorkspaceRequest(workspaceId: string): Promise<void> {
  return apiFetch(`/api/workspaces/${workspaceId}`, {
    method: 'DELETE',
  });
}

export function fetchWorkspaceMembers(
  workspaceId: string,
): Promise<{ members: WorkspaceMemberInfo[] }> {
  return apiFetch(`/api/workspaces/${workspaceId}/members`);
}

export function addWorkspaceMemberRequest(
  workspaceId: string,
  input: { email: string; role: 'admin' | 'member' },
): Promise<{ member: WorkspaceMemberInfo }> {
  return apiFetch(`/api/workspaces/${workspaceId}/members`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function removeWorkspaceMemberRequest(
  workspaceId: string,
  userId: string,
): Promise<void> {
  return apiFetch(`/api/workspaces/${workspaceId}/members/${userId}`, {
    method: 'DELETE',
  });
}
