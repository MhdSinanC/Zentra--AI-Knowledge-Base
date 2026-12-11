import { pool } from '../db/pool';
import { AppError } from '../middleware/errorHandler';
import * as userRepo from '../repositories/user.repository';
import * as workspaceRepo from '../repositories/workspace.repository';
import { WorkspaceMemberInfo, WorkspaceRole, WorkspaceSummary } from '../types/auth';
import { createWorkspaceSlug } from '../utils/slug';

/**
 * Lists all workspaces accessible to the authenticated user.
 */
export async function listUserWorkspaces(userId: string): Promise<WorkspaceSummary[]> {
  return workspaceRepo.findWorkspacesByUserId(userId);
}

/**
 * Creates a new isolated workspace and assigns the creator as 'owner'.
 */
export async function createWorkspace(
  userId: string,
  name: string,
): Promise<WorkspaceSummary> {
  const cleanName = name.trim();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const workspace = await workspaceRepo.insertWorkspaceWithOwner(
      {
        name: cleanName,
        slug: createWorkspaceSlug(cleanName),
        ownerId: userId,
      },
      client,
    );
    await client.query('COMMIT');
    return workspace;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Lists members of a workspace.
 */
export async function getWorkspaceMembers(
  workspaceId: string,
): Promise<WorkspaceMemberInfo[]> {
  return workspaceRepo.listMembers(workspaceId);
}

/**
 * Adds an existing user to a workspace while enforcing role hierarchy rules.
 */
export async function addWorkspaceMember(input: {
  workspaceId: string;
  actorRole: WorkspaceRole;
  email: string;
  role: 'admin' | 'member';
}): Promise<WorkspaceMemberInfo> {
  if (input.role === 'admin' && input.actorRole !== 'owner') {
    throw new AppError(
      403,
      'INSUFFICIENT_ROLE',
      'Only workspace owners can add admins',
    );
  }

  const targetUser = await userRepo.findUserByEmail(input.email.trim().toLowerCase());
  if (!targetUser) {
    throw new AppError(
      404,
      'USER_NOT_FOUND',
      'No registered user found with that email',
    );
  }

  const existingRole = await workspaceRepo.findMemberRole(
    input.workspaceId,
    targetUser.id,
  );
  if (existingRole) {
    throw new AppError(
      409,
      'ALREADY_MEMBER',
      'User is already a member of this workspace',
    );
  }

  return workspaceRepo.insertMember({
    workspaceId: input.workspaceId,
    userId: targetUser.id,
    role: input.role,
  });
}

/**
 * Removes a member from a workspace while enforcing role hierarchy and self-removal guards.
 */
export async function removeWorkspaceMember(input: {
  workspaceId: string;
  actorUserId: string;
  actorRole: WorkspaceRole;
  targetUserId: string;
}): Promise<void> {
  if (input.actorUserId === input.targetUserId) {
    throw new AppError(
      400,
      'CANNOT_REMOVE_SELF',
      'You cannot remove your own account from the workspace',
    );
  }

  const targetRole = await workspaceRepo.findMemberRole(
    input.workspaceId,
    input.targetUserId,
  );

  if (!targetRole) {
    throw new AppError(404, 'MEMBER_NOT_FOUND', 'Workspace member not found');
  }

  if (targetRole === 'owner' && input.actorRole !== 'owner') {
    throw new AppError(
      403,
      'INSUFFICIENT_ROLE',
      'Only workspace owners can remove an owner',
    );
  }

  if (targetRole === 'admin' && input.actorRole !== 'owner') {
    throw new AppError(
      403,
      'INSUFFICIENT_ROLE',
      'Only workspace owners can remove an admin',
    );
  }

  if (targetRole === 'owner') {
    const ownerCount = await workspaceRepo.countOwners(input.workspaceId);
    if (ownerCount <= 1) {
      throw new AppError(
        400,
        'LAST_OWNER',
        'Cannot remove the last owner of a workspace',
      );
    }
  }

  await workspaceRepo.deleteMember(input.workspaceId, input.targetUserId);
}

/**
 * Deletes a non-default workspace when the owner has more than one workspace.
 */
export async function deleteWorkspace(input: {
  workspaceId: string;
  actorUserId: string;
}): Promise<void> {
  const meta = await workspaceRepo.findWorkspaceMeta(input.workspaceId);
  if (!meta) {
    throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found');
  }

  if (meta.isDefault) {
    throw new AppError(
      400,
      'CANNOT_DELETE_DEFAULT_WORKSPACE',
      'Your default signup workspace cannot be deleted',
    );
  }

  const totalWorkspaces = await workspaceRepo.countUserWorkspaces(
    input.actorUserId,
  );
  if (totalWorkspaces <= 1) {
    throw new AppError(
      400,
      'LAST_WORKSPACE',
      'You must keep at least one workspace',
    );
  }

  await workspaceRepo.deleteWorkspaceById(input.workspaceId);
}
