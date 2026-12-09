import { Pool, QueryResult, QueryResultRow } from 'pg';
import { env } from '../config/env';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle PostgreSQL client error:', err);
});

/**
 * Executes a parameterized SQL query against the connection pool.
 */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export interface DatabaseHealth {
  connected: boolean;
  pgvectorEnabled: boolean;
}

/**
 * Verifies PostgreSQL reachability and whether the pgvector extension is installed.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  try {
    const result = await pool.query<{ pgvector_enabled: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS pgvector_enabled",
    );
    return {
      connected: true,
      pgvectorEnabled: Boolean(result.rows[0]?.pgvector_enabled),
    };
  } catch (err) {
    console.warn(
      '[db] Health check failed:',
      err instanceof Error ? err.message : String(err),
    );
    return {
      connected: false,
      pgvectorEnabled: false,
    };
  }
}

/**
 * Gracefully drains all active connections in the PostgreSQL pool.
 */
export async function closePool(): Promise<void> {
  await pool.end();
}
