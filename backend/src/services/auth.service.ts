import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import * as userRepo from '../repositories/user.repository';
import * as workspaceRepo from '../repositories/workspace.repository';
import { AuthUser, WorkspaceSummary } from '../types/auth';
import { signAccessToken } from '../utils/jwt';
import { hashPassword, verifyPassword } from '../utils/password';
import { createWorkspaceSlug } from '../utils/slug';

export interface AuthSessionResult {
  token: string;
  user: AuthUser;
  workspaces: WorkspaceSummary[];
}

/**
 * Registers a new user and provisions their initial personal workspace atomically.
 */
export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
  workspaceName?: string;
}): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim();
  const passwordHash = await hashPassword(input.password);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await userRepo.findUserByEmail(email, client);
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const user = await userRepo.insertUser({ email, passwordHash, name }, client);
    const defaultWorkspaceName =
      input.workspaceName?.trim() || `${name}'s Workspace`;
    const workspace = await workspaceRepo.insertWorkspaceWithOwner(
      {
        name: defaultWorkspaceName,
        slug: createWorkspaceSlug(defaultWorkspaceName),
        ownerId: user.id,
        isDefault: true,
      },
      client,
    );

    await client.query('COMMIT');

    const token = signAccessToken(user);
    return { token, user, workspaces: [workspace] };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Authenticates an existing user and returns a JWT plus their workspaces.
 */
export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();
  const userRecord = await userRepo.findUserByEmail(email);

  if (!userRecord) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const valid = await verifyPassword(input.password, userRecord.passwordHash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const user: AuthUser = {
    id: userRecord.id,
    email: userRecord.email,
    name: userRecord.name,
  };

  const workspaces = await workspaceRepo.findWorkspacesByUserId(user.id);
  const token = signAccessToken(user);

  return { token, user, workspaces };
}

/**
 * Fetches the current user's profile and workspace memberships.
 */
export async function getCurrentSession(
  userId: string,
): Promise<{ user: AuthUser; workspaces: WorkspaceSummary[] }> {
  const user = await userRepo.findUserById(userId);
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists');
  }

  const workspaces = await workspaceRepo.findWorkspacesByUserId(user.id);
  return { user, workspaces };
}

/**
 * Permanently deletes a user account and all workspaces owned/created by that user.
 * Workspace cascades remove all admins, members, documents, chunks, and chats inside them.
 */
export async function deleteUserAccount(userId: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await userRepo.deleteOwnedWorkspacesByUserId(userId, client);
    const deleted = await userRepo.deleteUserById(userId, client);
    if (!deleted) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Account no longer exists');
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
