import { Router } from 'express';
import { z } from 'zod';
import * as workspaceController from '../controllers/workspace.controller';
import { requireAuth, requireWorkspaceRole } from '../middleware/auth';
import { validateBody, validateParams } from '../middleware/validate';

export const workspaceRouter = Router();

const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2, 'Workspace name must be at least 2 characters').max(80),
});

const addMemberSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  role: z.enum(['admin', 'member']).default('member'),
});

const removeMemberParamsSchema = z.object({
  workspaceId: z.string().uuid('Invalid workspace ID'),
  userId: z.string().uuid('Invalid user ID'),
});

workspaceRouter.use(requireAuth);

workspaceRouter.get('/', workspaceController.listWorkspaces);
workspaceRouter.post(
  '/',
  validateBody(createWorkspaceSchema),
  workspaceController.createWorkspace,
);

workspaceRouter.delete(
  '/:workspaceId',
  requireWorkspaceRole('owner'),
  workspaceController.deleteWorkspace,
);

workspaceRouter.get(
  '/:workspaceId/members',
  requireWorkspaceRole('owner', 'admin', 'member'),
  workspaceController.listMembers,
);

workspaceRouter.post(
  '/:workspaceId/members',
  requireWorkspaceRole('owner', 'admin'),
  validateBody(addMemberSchema),
  workspaceController.addMember,
);

workspaceRouter.delete(
  '/:workspaceId/members/:userId',
  validateParams(removeMemberParamsSchema),
  requireWorkspaceRole('owner', 'admin'),
  workspaceController.removeMember,
);
