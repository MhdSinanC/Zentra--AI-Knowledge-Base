import { NextFunction, Request, Response, Router } from 'express';
import { env } from '../config/env';
import { checkDatabaseHealth } from '../db/pool';

export const healthRouter = Router();

/**
 * GET /api/health
 * Verifies API liveness, PostgreSQL connectivity, pgvector, and active AI models.
 */
healthRouter.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const db = await checkDatabaseHealth();
    const healthy = db.connected && db.pgvectorEnabled;

    const llmModel =
      env.LLM_PROVIDER === 'gemini' ? env.GEMINI_CHAT_MODEL : env.OLLAMA_CHAT_MODEL;
    const embeddingModel =
      env.EMBEDDING_PROVIDER === 'gemini'
        ? env.GEMINI_EMBED_MODEL
        : env.OLLAMA_EMBED_MODEL;

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      service: 'zentra-backend',
      environment: env.NODE_ENV,
      database: db.connected ? 'connected' : 'disconnected',
      pgvector: db.pgvectorEnabled,
      providers: {
        llm: env.LLM_PROVIDER,
        llmModel,
        embedding: env.EMBEDDING_PROVIDER,
        embeddingModel,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});
