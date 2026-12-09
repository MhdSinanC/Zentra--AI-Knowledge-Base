import { NextFunction, Request, Response } from 'express';
import { AppError } from '../middleware/errorHandler';
import * as ragService from '../services/rag.service';

/**
 * GET /api/workspaces/:workspaceId/chat/conversations
 */
export async function listConversations(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const conversations = await ragService.listUserConversations(
      req.workspaceMember!.workspaceId,
      req.user!.id,
    );
    res.json({ conversations });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/workspaces/:workspaceId/chat/conversations/:conversationId
 */
export async function getConversation(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await ragService.getConversationDetail(
      req.workspaceMember!.workspaceId,
      req.user!.id,
      req.params.conversationId as string,
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
}

/**
 * DELETE /api/workspaces/:workspaceId/chat/conversations/:conversationId
 */
export async function deleteConversation(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await ragService.deleteUserConversation(
      req.workspaceMember!.workspaceId,
      req.user!.id,
      req.params.conversationId as string,
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/workspaces/:workspaceId/chat
 */
export async function askQuestion(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await ragService.askWorkspaceQuestion({
      workspaceId: req.workspaceMember!.workspaceId,
      userId: req.user!.id,
      question: req.body.question,
      conversationId: req.body.conversationId,
      topK: req.body.topK,
      minScore: req.body.minScore,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/workspaces/:workspaceId/chat/stream
 */
export async function streamQuestion(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const abortController = new AbortController();
  let streamStarted = false;

  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const writeEvent = (event: string, payload: unknown) => {
    if (!res.writableEnded) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const result = await ragService.streamWorkspaceQuestion({
      workspaceId: req.workspaceMember!.workspaceId,
      userId: req.user!.id,
      question: req.body.question,
      conversationId: req.body.conversationId,
      topK: req.body.topK,
      minScore: req.body.minScore,
      signal: abortController.signal,
      onCitations: (citations) => {
        streamStarted = true;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        writeEvent('citations', { citations });
      },
      onToken: (delta) => {
        writeEvent('token', { delta });
      },
    });

    writeEvent('done', result);
    res.end();
  } catch (err) {
    if (abortController.signal.aborted) {
      if (!res.writableEnded) res.end();
      return;
    }

    if (!streamStarted && !res.headersSent) {
      next(err);
      return;
    }

    const code = err instanceof AppError ? err.code : 'STREAM_ERROR';
    const message =
      err instanceof Error ? err.message : 'Failed to generate response';
    writeEvent('error', { code, message });
    res.end();
  }
}
