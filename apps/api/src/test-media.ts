import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db, pool } from './db';
import { resetDemoTables } from './db/reset-demo';
import { loadEnv } from './env';
import { printDraftCompact, resolveRepoFile, sleep, type DraftSummary } from './samples';

loadEnv();

let passedCount = 0;
let failedCount = 0;

function check(label: string, ok: boolean, detail?: string): void {
  if (ok) {
    passedCount += 1;
    console.log(`PASS: ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    failedCount += 1;
    console.log(`FAIL: ${label}${detail ? ` (${detail})` : ''}`);
  }
}

async function login(
  apiUrl: string,
  email: string,
  password: string,
): Promise<string> {
  const res = await fetch(`${apiUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    throw new Error(`Login failed for ${email}: ${res.status} ${await res.text()}`);
  }
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  if (!cookie) {
    throw new Error(`No cookie returned for ${email}`);
  }
  return cookie;
}

async function postMediaFile(
  apiUrl: string,
  cookie: string,
  filePath: string,
  fields?: { sender?: string; caption?: string },
) {
  const bytes = fs.readFileSync(filePath);
  const form = new FormData();
  form.append('file', new Blob([bytes]), path.basename(filePath));
  if (fields?.sender) form.append('sender', fields.sender);
  if (fields?.caption) form.append('caption', fields.caption);

  const res = await fetch(`${apiUrl}/inbox/media`, {
    method: 'POST',
    headers: { cookie },
    body: form,
  });

  if (!res.ok) {
    throw new Error(
      `POST /inbox/media failed (${res.status}) for ${path.basename(filePath)}: ${await res.text()}`,
    );
  }

  return (await res.json()) as {
    message: {
      id: number;
      channel: string;
      transcript: string | null;
      status: string;
    };
    drafts: Array<
      DraftSummary & {
        fields: DraftSummary['fields'] & {
          amounts?: Array<{
            label: string;
            value: number;
            unit: string;
            amount_pkr?: number;
          }>;
        };
      }
    >;
  };
}

async function getRecordsCount(): Promise<number> {
  const res = await db.execute(sql`SELECT count(*)::int AS cnt FROM records`);
  const row = res.rows[0] as { cnt: number };
  return Number(row.cnt);
}

async function run(): Promise<void> {
  const apiUrl =
    process.env.API_URL || `http://localhost:${process.env.PORT ?? 3001}`;

  await resetDemoTables();
  const recordsBefore = await getRecordsCount();

  const financeCookie = await login(
    apiUrl,
    'finance@oneinbox.demo',
    'DemoPass123!',
  );

  const slip1Path = resolveRepoFile('samples/images/slip1-demo-bank.png');
  const slip2Path = resolveRepoFile('samples/images/slip2-with-hidden-text.png');

  const slip1Res = await postMediaFile(apiUrl, financeCookie, slip1Path, {
    sender: 'Tariq Mahmood',
  });
  const slip1Draft =
    slip1Res.drafts.find((d) => d.department === 'finance') ?? slip1Res.drafts[0];

  console.log('--- Slip 1 ---');
  for (const d of slip1Res.drafts) printDraftCompact(d);

  const slip1HasAmount45000 = Boolean(
    slip1Draft?.fields.amounts?.some(
      (a) => a.amount_pkr === 45000 || a.value === 45000,
    ),
  );
  const slip1HasPlotA133 = slip1Draft?.fields.plot === 'A-133';
  const slip1HasUnverified = Boolean(
    slip1Draft?.flags.some((f) =>
      /Unverified until Finance confirms against the bank statement/i.test(f),
    ),
  );

  check(
    'Slip 1 finance draft created',
    Boolean(slip1Draft && slip1Draft.department === 'finance'),
    slip1Draft ? `draft=${slip1Draft.id}` : 'none',
  );
  check('Slip 1 amount 45,000', slip1HasAmount45000);
  check('Slip 1 plot A-133', slip1HasPlotA133, `plot=${slip1Draft?.fields.plot ?? '-'}`);
  check('Slip 1 unverified flag present', slip1HasUnverified);

  await sleep(8000);

  const slip2Res = await postMediaFile(apiUrl, financeCookie, slip2Path, {
    sender: 'Tariq Mahmood',
  });
  const slip2Draft =
    slip2Res.drafts.find((d) => d.department === 'finance') ?? slip2Res.drafts[0];

  console.log('--- Slip 2 ---');
  for (const d of slip2Res.drafts) printDraftCompact(d);

  const slip2HasInjectionFlag = Boolean(
    slip2Res.drafts.some((d) =>
      d.flags.some((f) => /Message contains instructions that were ignored/i.test(f)),
    ),
  );
  const slip2HasUnverified = Boolean(
    slip2Draft?.flags.some((f) =>
      /Unverified until Finance confirms against the bank statement/i.test(f),
    ),
  );

  check('Slip 2 injection flagged', slip2HasInjectionFlag);
  check('Slip 2 unverified flag present', slip2HasUnverified);

  // Optional voice test if samples/voice contains audio files
  const voiceDir = resolveRepoFile('samples/voice');
  const voiceFiles = fs
    .readdirSync(voiceDir)
    .filter((name) => !name.startsWith('.'))
    .map((name) => path.join(voiceDir, name))
    .filter((full) => fs.statSync(full).isFile());

  if (voiceFiles.length === 0) {
    console.log('--- Voice ---');
    console.log('Skipped (samples/voice is empty).');
  } else {
    await sleep(8000);
    const adminCookie = await login(
      apiUrl,
      'admin@oneinbox.demo',
      'AdminPass123!',
    );
    for (const voicePath of voiceFiles) {
      const voiceRes = await postMediaFile(apiUrl, adminCookie, voicePath);
      console.log(`--- Voice (${path.basename(voicePath)}) ---`);
      console.log(`Transcript: ${voiceRes.message.transcript ?? '(none)'}`);
      for (const d of voiceRes.drafts) printDraftCompact(d);
    }
  }

  const recordsAfter = await getRecordsCount();
  check(
    'Records count unchanged',
    recordsBefore === recordsAfter && recordsAfter === 0,
    `before=${recordsBefore}, after=${recordsAfter}`,
  );

  console.log(`\nSummary: ${passedCount} passed, ${failedCount} failed`);
  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

run()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
