import { sql } from 'drizzle-orm';
import { db, pool } from './index';

export async function resetDemoTables(): Promise<void> {
  await db.execute(
    sql`TRUNCATE TABLE audit_log, records, drafts, messages RESTART IDENTITY`,
  );
}

if (require.main === module) {
  resetDemoTables()
    .then(() => {
      console.log('Reset demo tables (audit_log, records, drafts, messages).');
    })
    .catch((err) => {
      console.error('Failed to reset demo tables:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await pool.end();
    });
}
