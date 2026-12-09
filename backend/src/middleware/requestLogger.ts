import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

/**
 * Logs safe HTTP request metadata (method, path, status, latency) without secrets.
 */
export function requestLogger(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (env.NODE_ENV === 'test') {
    next();
    return;
  }

  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
    console.log(
      `[http] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs.toFixed(1)}ms`,
    );
  });

  next();
}
