import type { AuthSessionResponse, AuthUser, WorkspaceSummary } from '../types/auth';
import { apiFetch } from './client';

export function registerRequest(input: {
  name: string;
  email: string;
  password: string;
  workspaceName?: string;
}): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function loginRequest(input: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return apiFetch<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function fetchMeRequest(): Promise<{
  user: AuthUser;
  workspaces: WorkspaceSummary[];
}> {
  return apiFetch('/api/auth/me');
}

export function logoutRequest(): Promise<{ message: string }> {
  return apiFetch('/api/auth/logout', { method: 'POST' });
}

export function deleteAccountRequest(): Promise<void> {
  return apiFetch<void>('/api/auth/me', { method: 'DELETE' });
}
