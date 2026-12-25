import { sql } from 'drizzle-orm';
import { db, pool } from './index';
import { dealers, installments, owners, plots, users } from './schema';
import { buildSeedDataset } from './seed-data';

async function seed(): Promise<void> {
  console.log('Seeding database...');

  const data = await buildSeedDataset();

  await db.execute(
    sql`TRUNCATE TABLE audit_log, records, drafts, messages, installments, owners, dealers, plots, users RESTART IDENTITY CASCADE`,
  );

  await db.insert(users).values(data.users.map(({ id: _id, ...row }) => row));
  await db.insert(plots).values(data.plots.map(({ id: _id, ...row }) => row));
  await db
    .insert(owners)
    .values(data.owners.map(({ id: _id, ...row }) => row));
  await db
    .insert(dealers)
    .values(data.dealers.map(({ id: _id, ...row }) => row));
  await db
    .insert(installments)
    .values(data.installments.map(({ id: _id, ...row }) => row));

  console.log(
    `Seeded ${data.users.length} users, ${data.plots.length} plots, ${data.owners.length} owners, ${data.dealers.length} dealers, ${data.installments.length} installments.`,
  );
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
