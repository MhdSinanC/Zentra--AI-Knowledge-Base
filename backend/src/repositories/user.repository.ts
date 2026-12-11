import { PoolClient } from 'pg';
import { pool } from '../db/pool';
import { AuthUser } from '../types/auth';

export interface UserRecord extends AuthUser {
  passwordHash: string;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
}

/**
 * Finds a user record including passwordHash for authentication checks.
 */
export async function findUserByEmail(
  email: string,
  client?: PoolClient,
): Promise<UserRecord | null> {
  const db = client ?? pool;
  const result = await db.query<UserRow>(
    'SELECT id, email, name, password_hash FROM users WHERE email = $1',
    [email],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
  };
}

/**
 * Finds safe public profile fields for a user by ID.
 */
export async function findUserById(id: string): Promise<AuthUser | null> {
  const result = await pool.query<AuthUser>(
    'SELECT id, email, name FROM users WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

/**
 * Inserts a new user inside an active database transaction.
 */
export async function insertUser(
  params: { email: string; passwordHash: string; name: string },
  client: PoolClient,
): Promise<AuthUser> {
  const result = await client.query<AuthUser>(
    `INSERT INTO users (email, password_hash, name)
     VALUES ($1, $2, $3)
     RETURNING id, email, name`,
    [params.email, params.passwordHash, params.name],
  );
  return result.rows[0];
}

/**
 * Deletes every workspace owned or created by the user inside a transaction.
 * Foreign-key cascades remove all members, documents, chunks, and chats in those workspaces.
 */
export async function deleteOwnedWorkspacesByUserId(
  userId: string,
  client: PoolClient,
): Promise<void> {
  await client.query(
    `DELETE FROM workspaces
     WHERE created_by = $1
        OR id IN (
          SELECT workspace_id
          FROM workspace_members
          WHERE user_id = $1 AND role = 'owner'
        )`,
    [userId],
  );
}

/**
 * Deletes a user row inside a transaction, returning true if the row existed.
 */
export async function deleteUserById(
  userId: string,
  client: PoolClient,
): Promise<boolean> {
  const result = await client.query('DELETE FROM users WHERE id = $1', [userId]);
  return (result.rowCount ?? 0) > 0;
}
