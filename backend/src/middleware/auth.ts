import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import * as workspaceRepo from '../repositories/workspace.repository';
import { WorkspaceRole } from '../types/auth';
import { verifyAccessToken } from '../utils/jwt';
import { AppError } from './errorHandler';

const uuidSchema = z.string().uuid();

/**
 * Verifies the Authorization Bearer JWT and populates req.user.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication token is required'));
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication token is required'));
    return;
  }

  try {
    req.user = verifyAccessToken(token);
    next();
  } catch {
    next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token'));
  }
}

/**
 * Enforces multi-tenant workspace membership and role-based access control.
 * Must run after requireAuth on routes containing :workspaceId.
 */
export function requireWorkspaceRole(...allowedRoles: WorkspaceRole[]) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
      }

      const workspaceIdCheck = uuidSchema.safeParse(req.params.workspaceId);
      if (!workspaceIdCheck.success) {
        throw new AppError(400, 'INVALID_WORKSPACE_ID', 'Invalid workspace ID format');
      }

      const workspaceId = workspaceIdCheck.data;
      const role = await workspaceRepo.findMemberRole(workspaceId, req.user.id);

      if (!role) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'You do not have access to this workspace',
        );
      }

      if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
        throw new AppError(
          403,
          'INSUFFICIENT_ROLE',
          'Your workspace role does not allow this action',
        );
      }

      req.workspaceMember = { workspaceId, role };
      next();
    } catch (err) {
      next(err);
    }
  };
}
