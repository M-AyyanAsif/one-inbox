import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { loadEnv } from '../env';
import * as schema from './schema';

loadEnv();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required');
}

export const pool = new Pool({
  connectionString: databaseUrl,
});

export const db = drizzle(pool, { schema });

/**
 * Verifies PostgreSQL connectivity using a lightweight query.
 */
export async function checkDbConnection(): Promise<void> {
  await pool.query('SELECT 1');
}
