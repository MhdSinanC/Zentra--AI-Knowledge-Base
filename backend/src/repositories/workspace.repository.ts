import { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { WorkspaceMemberInfo, WorkspaceRole, WorkspaceSummary } from '../types/auth';

interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  is_default: boolean;
  created_at: Date;
}

interface MemberRow {
  user_id: string;
  name: string;
  email: string;
  role: WorkspaceRole;
  created_at: Date;
}

/**
 * Lists all workspaces a user belongs to, along with their role in each.
 */
export async function findWorkspacesByUserId(userId: string): Promise<WorkspaceSummary[]> {
  const result = await pool.query<WorkspaceRow>(
    `SELECT w.id, w.name, w.slug, wm.role, w.is_default, w.created_at
     FROM workspaces w
     INNER JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE wm.user_id = $1
     ORDER BY w.created_at ASC`,
    [userId],
  );

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: row.role,
    isDefault: Boolean(row.is_default),
    createdAt: row.created_at.toISOString(),
  }));
}

/**
 * Creates a workspace and adds its creator as 'owner' inside a transaction.
 */
export async function insertWorkspaceWithOwner(
  params: { name: string; slug: string; ownerId: string; isDefault?: boolean },
  client: PoolClient,
): Promise<WorkspaceSummary> {
  const isDefault = Boolean(params.isDefault);
  const wsResult = await client.query<{
    id: string;
    name: string;
    slug: string;
    is_default: boolean;
    created_at: Date;
  }>(
    `INSERT INTO workspaces (name, slug, created_by, is_default)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, slug, is_default, created_at`,
    [params.name, params.slug, params.ownerId, isDefault],
  );

  const ws = wsResult.rows[0];

  await client.query(
    `INSERT INTO workspace_members (workspace_id, user_id, role)
     VALUES ($1, $2, 'owner')`,
    [ws.id, params.ownerId],
  );

  return {
    id: ws.id,
    name: ws.name,
    slug: ws.slug,
    role: 'owner',
    isDefault: Boolean(ws.is_default),
    createdAt: ws.created_at.toISOString(),
  };
}

/**
 * Returns a user's role within a workspace, or null if they are not a member.
 */
export async function findMemberRole(
  workspaceId: string,
  userId: string,
): Promise<WorkspaceRole | null> {
  const result = await pool.query<{ role: WorkspaceRole }>(
    `SELECT role
     FROM workspace_members
     WHERE workspace_id = $1 AND user_id = $2`,
    [workspaceId, userId],
  );
  return result.rows[0]?.role ?? null;
}

/**
 * Lists all members belonging to a workspace.
 */
export async function listMembers(workspaceId: string): Promise<WorkspaceMemberInfo[]> {
  const result = await pool.query<MemberRow>(
    `SELECT u.id AS user_id, u.name, u.email, wm.role, wm.created_at
     FROM workspace_members wm
     INNER JOIN users u ON u.id = wm.user_id
     WHERE wm.workspace_id = $1
     ORDER BY wm.created_at ASC`,
    [workspaceId],
  );

  return result.rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    email: row.email,
    role: row.role,
    joinedAt: row.created_at.toISOString(),
  }));
}

/**
 * Adds a user to a workspace with the given role and returns their member info.
 */
export async function insertMember(params: {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
}): Promise<WorkspaceMemberInfo> {
  const result = await pool.query<{ created_at: Date }>(
    `INSERT INTO workspace_members (workspace_id, user_id, role)
     VALUES ($1, $2, $3)
     RETURNING created_at`,
    [params.workspaceId, params.userId, params.role],
  );

  const userResult = await pool.query<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE id = $1',
    [params.userId],
  );
  const user = userResult.rows[0];

  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    role: params.role,
    joinedAt: result.rows[0].created_at.toISOString(),
  };
}

/**
 * Counts how many owners currently exist in a workspace.
 */
export async function countOwners(workspaceId: string): Promise<number> {
  const result = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM workspace_members
     WHERE workspace_id = $1 AND role = 'owner'`,
    [workspaceId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Removes a user from a workspace.
 */
export async function deleteMember(workspaceId: string, userId: string): Promise<void> {
  await pool.query(
    `DELETE FROM workspace_members
     WHERE workspace_id = $1 AND user_id = $2`,
    [workspaceId, userId],
  );
}

/**
 * Fetches workspace metadata needed before deletion checks.
 */
export async function findWorkspaceMeta(
  workspaceId: string,
): Promise<{ id: string; isDefault: boolean } | null> {
  const result = await pool.query<{ id: string; is_default: boolean }>(
    'SELECT id, is_default FROM workspaces WHERE id = $1',
    [workspaceId],
  );
  const row = result.rows[0];
  return row ? { id: row.id, isDefault: Boolean(row.is_default) } : null;
}

/**
 * Counts how many workspaces a user currently belongs to.
 */
export async function countUserWorkspaces(userId: string): Promise<number> {
  const result = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM workspace_members WHERE user_id = $1',
    [userId],
  );
  return Number(result.rows[0]?.count ?? 0);
}

/**
 * Deletes a workspace (cascading to members, documents, chunks, and chats).
 */
export async function deleteWorkspaceById(workspaceId: string): Promise<void> {
  await pool.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
}
