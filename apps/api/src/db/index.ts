import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { loadEnv } from '../env';
import * as schema from './schema';

loadEnv();

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required');
}

const useSsl = /[?&]sslmode=require(?:&|$)/i.test(databaseUrl);

const poolConfig: PoolConfig = {
  connectionString: databaseUrl,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
};

export const pool = new Pool(poolConfig);

function isWakeupRetryableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { code?: string; message?: string };
  const code = anyErr.code ?? '';
  if (
    ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', '57P01', '57P03'].includes(code)
  ) {
    return true;
  }
  const msg = anyErr.message ?? '';
  return /connection terminated|timeout|starting up|closed|econnreset|etimedout/i.test(
    msg,
  );
}

type ConnectCallback = (
  err: Error | undefined,
  client: PoolClient | undefined,
  done: (release?: unknown) => void,
) => void;

const rawConnect = pool.connect.bind(pool) as {
  (): Promise<PoolClient>;
  (cb: ConnectCallback): void;
};

pool.connect = function connectWithWakeupRetry(
  callback?: ConnectCallback,
): Promise<PoolClient> | void {
  if (typeof callback === 'function') {
    rawConnect((err, client, done) => {
      if (!err || !isWakeupRetryableError(err)) {
        callback(err, client, done);
        return;
      }
      setTimeout(() => {
        rawConnect(callback);
      }, 1500);
    });
    return;
  }

  return rawConnect().catch(async (err) => {
    if (!isWakeupRetryableError(err)) {
      throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return rawConnect();
  });
} as typeof pool.connect;

export const db = drizzle(pool, { schema });

/**
 * Verifies PostgreSQL connectivity using a lightweight query (with one retry if DB was asleep).
 */
export async function checkDbConnection(): Promise<void> {
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    if (!isWakeupRetryableError(err)) {
      throw err;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await pool.query('SELECT 1');
  }
}
