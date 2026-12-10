import { NextFunction, Request, Response } from 'express';
import * as documentService from '../services/document.service';

/**
 * GET /api/workspaces/:workspaceId/documents
 */
export async function listDocuments(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const documents = await documentService.listWorkspaceDocuments(
      req.workspaceMember!.workspaceId,
    );
    res.json({ documents });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/workspaces/:workspaceId/documents/:documentId
 */
export async function getDocument(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const document = await documentService.getWorkspaceDocument(
      req.workspaceMember!.workspaceId,
      req.params.documentId as string,
    );
    res.json({ document });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/workspaces/:workspaceId/documents
 * Extracts PDF text immediately and starts chunk embedding in the background (202 Accepted).
 */
export async function uploadDocument(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const document = await documentService.enqueueUploadWorkspaceDocument({
      workspaceId: req.workspaceMember!.workspaceId,
      userId: req.user!.id,
      file: req.file,
    });
    res.status(202).json({ document });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/workspaces/:workspaceId/documents/:documentId/reindex
 * Resumes or restarts background chunk indexing (202 Accepted).
 */
export async function reindexDocument(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const document = await documentService.enqueueReindexWorkspaceDocument(
      req.workspaceMember!.workspaceId,
      req.params.documentId as string,
    );
    res.status(202).json({ document });
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/workspaces/:workspaceId/documents/:documentId
 */
export async function deleteDocument(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await documentService.deleteWorkspaceDocument(
      req.workspaceMember!.workspaceId,
      req.params.documentId as string,
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}
