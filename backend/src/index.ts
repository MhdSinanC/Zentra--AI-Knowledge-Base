import { createApp } from './app';
import { env } from './config/env';
import { closePool } from './db/pool';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.log(
    `[zentra-backend] listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
  );
});

let shuttingDown = false;

/**
 * Gracefully stops accepting HTTP requests and drains the PostgreSQL pool.
 */
function shutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  console.log(`[zentra-backend] Received ${signal}, shutting down...`);
  server.close(async (serverErr) => {
    if (serverErr) {
      console.error('[zentra-backend] Error closing HTTP server:', serverErr);
    }
    try {
      await closePool();
      console.log('[zentra-backend] PostgreSQL pool closed.');
      process.exit(serverErr ? 1 : 0);
    } catch (dbErr) {
      console.error('[zentra-backend] Error closing PostgreSQL pool:', dbErr);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
