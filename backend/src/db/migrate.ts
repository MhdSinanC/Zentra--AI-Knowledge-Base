import fs from 'fs';
import path from 'path';
import { closePool, pool } from './pool';

/**
 * Runs pending SQL migrations in filename order inside individual transactions.
 */
async function runMigrations(): Promise<void> {
  const migrationsDir = path.resolve(__dirname, 'migrations');

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedResult = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations',
  );
  const applied = new Set(appliedResult.rows.map((row) => row.filename));

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  let appliedCount = 0;

  for (const filename of files) {
    if (applied.has(filename)) {
      continue;
    }

    const filePath = path.join(migrationsDir, filename);
    const sql = fs.readFileSync(filePath, 'utf8');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1)',
        [filename],
      );
      await client.query('COMMIT');
      console.log(`[migrate] Applied ${filename}`);
      appliedCount += 1;
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`[migrate] Failed on ${filename}:`, err);
      throw err;
    } finally {
      client.release();
    }
  }

  if (appliedCount === 0) {
    console.log('[migrate] No pending migrations.');
  } else {
    console.log(`[migrate] Successfully applied ${appliedCount} migration(s).`);
  }
}

runMigrations()
  .catch((err) => {
    console.error('[migrate] Migration runner exited with error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
