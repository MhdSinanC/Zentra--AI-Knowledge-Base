export type WorkspaceRole = 'owner' | 'admin' | 'member';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  isDefault: boolean;
  createdAt: string;
}

export interface WorkspaceMemberInfo {
  userId: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface AuthSessionResponse {
  token: string;
  user: AuthUser;
  workspaces: WorkspaceSummary[];
}
