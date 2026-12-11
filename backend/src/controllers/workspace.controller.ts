import { NextFunction, Request, Response } from 'express';
import * as workspaceService from '../services/workspace.service';

/**
 * GET /api/workspaces
 */
export async function listWorkspaces(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const workspaces = await workspaceService.listUserWorkspaces(req.user!.id);
    res.json({ workspaces });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/workspaces
 */
export async function createWorkspace(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const workspace = await workspaceService.createWorkspace(
      req.user!.id,
      req.body.name,
    );
    res.status(201).json({ workspace });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/workspaces/:workspaceId
 */
export async function deleteWorkspace(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await workspaceService.deleteWorkspace({
      workspaceId: req.workspaceMember!.workspaceId,
      actorUserId: req.user!.id,
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/workspaces/:workspaceId/members
 */
export async function listMembers(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const members = await workspaceService.getWorkspaceMembers(
      req.workspaceMember!.workspaceId,
    );
    res.json({ members });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/workspaces/:workspaceId/members
 */
export async function addMember(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const member = await workspaceService.addWorkspaceMember({
      workspaceId: req.workspaceMember!.workspaceId,
      actorRole: req.workspaceMember!.role,
      email: req.body.email,
      role: req.body.role,
    });
    res.status(201).json({ member });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/workspaces/:workspaceId/members/:userId
 */
export async function removeMember(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await workspaceService.removeWorkspaceMember({
      workspaceId: req.workspaceMember!.workspaceId,
      actorUserId: req.user!.id,
      actorRole: req.workspaceMember!.role,
      targetUserId: req.params.userId as string,
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}
