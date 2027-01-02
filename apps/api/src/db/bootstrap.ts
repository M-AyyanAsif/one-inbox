import fs from 'node:fs';
import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { checkDbConnection, db, pool } from './index';

function resolvePath(candidates: string[], description: string): string {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Could not find ${description} (checked: ${candidates.join(', ')})`);
}

async function bootstrapDatabase(): Promise<void> {
  await checkDbConnection();

  const migrationsFolder = resolvePath(
    [
      path.resolve(__dirname, 'migrations'),
      path.resolve(__dirname, '../../src/db/migrations'),
      path.resolve(process.cwd(), 'src/db/migrations'),
      path.resolve(process.cwd(), 'apps/api/src/db/migrations'),
    ],
    'Drizzle migrations directory',
  );

  await migrate(db, { migrationsFolder });
  console.log(`Database migrations applied (${migrationsFolder}).`);

  const countResult = await pool.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM users',
  );
  const userCount = Number(countResult.rows[0]?.count ?? 0);

  if (userCount === 0) {
    const seedSqlPath = resolvePath(
      [
        path.resolve(process.cwd(), 'db/seed.sql'),
        path.resolve(process.cwd(), '../../db/seed.sql'),
        path.resolve(__dirname, '../../../../db/seed.sql'),
      ],
      'db/seed.sql',
    );
    const seedSql = fs.readFileSync(seedSqlPath, 'utf8');
    await pool.query(seedSql);
    console.log(`Seeded demo data from ${seedSqlPath}.`);
  } else {
    console.log(`Skipping db/seed.sql (users table already has ${userCount} rows).`);
  }
}

bootstrapDatabase()
  .catch((err) => {
    console.error('Database bootstrap failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end().catch(() => undefined);
  });
