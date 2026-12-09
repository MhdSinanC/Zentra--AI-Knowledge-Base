import { NextFunction, Request, Response } from 'express';
import * as searchService from '../services/search.service';

/**
 * POST /api/workspaces/:workspaceId/search
 */
export async function searchWorkspace(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await searchService.searchWorkspaceChunks({
      workspaceId: req.workspaceMember!.workspaceId,
      query: req.body.query,
      topK: req.body.topK,
      minScore: req.body.minScore,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}
