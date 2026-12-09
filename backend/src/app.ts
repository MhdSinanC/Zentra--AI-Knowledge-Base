import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { aiLimiter, apiLimiter, authLimiter } from './middleware/rateLimit';
import { requestLogger } from './middleware/requestLogger';
import { authRouter } from './routes/auth.routes';
import { chatRouter } from './routes/chat.routes';
import { documentRouter } from './routes/document.routes';
import { healthRouter } from './routes/health.routes';
import { searchRouter } from './routes/search.routes';
import { workspaceRouter } from './routes/workspace.routes';

/**
 * Builds and configures the Express application without binding a network port.
 */
export function createApp() {
  const app = express();
  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(
    cors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLogger);

  app.use('/api/health', healthRouter);

  app.use('/api', apiLimiter);
  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api/workspaces', workspaceRouter);
  app.use('/api/workspaces/:workspaceId/documents', aiLimiter, documentRouter);
  app.use('/api/workspaces/:workspaceId/search', aiLimiter, searchRouter);
  app.use('/api/workspaces/:workspaceId/chat', aiLimiter, chatRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
