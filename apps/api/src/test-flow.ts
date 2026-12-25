import fs from 'node:fs';
import { sql } from 'drizzle-orm';
import { db, pool } from './db';
import { resetDemoTables } from './db/reset-demo';
import { loadEnv } from './env';
import { resolveRepoFile, sleep } from './samples';

loadEnv();

interface SampleMessage {
  channel: string;
  sender?: string;
  text: string;
}

interface DraftResponse {
  id: number;
  department: string;
  status: string;
  questions: string[];
  flags: string[];
  fields: Record<string, unknown>;
}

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

async function login(apiUrl: string, email: string, password: string): Promise<string> {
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

async function countTableRows(): Promise<{
  records: number;
  drafts: number;
  messages: number;
  audit_log: number;
  plots: number;
  owners: number;
  dealers: number;
  installments: number;
  users: number;
}> {
  const res = await db.execute(sql`
    SELECT
      (SELECT count(*)::int FROM records) AS records,
      (SELECT count(*)::int FROM drafts) AS drafts,
      (SELECT count(*)::int FROM messages) AS messages,
      (SELECT count(*)::int FROM audit_log) AS audit_log,
      (SELECT count(*)::int FROM plots) AS plots,
      (SELECT count(*)::int FROM owners) AS owners,
      (SELECT count(*)::int FROM dealers) AS dealers,
      (SELECT count(*)::int FROM installments) AS installments,
      (SELECT count(*)::int FROM users) AS users
  `);
  const r = res.rows[0] as Record<string, unknown>;
  return {
    records: Number(r.records),
    drafts: Number(r.drafts),
    messages: Number(r.messages),
    audit_log: Number(r.audit_log),
    plots: Number(r.plots),
    owners: Number(r.owners),
    dealers: Number(r.dealers),
    installments: Number(r.installments),
    users: Number(r.users),
  };
}

async function run(): Promise<void> {
  const apiUrl =
    process.env.API_URL || `http://localhost:${process.env.PORT ?? 3001}`;
  const samplesPath = resolveRepoFile('samples/messages.json');
  const samples = JSON.parse(
    fs.readFileSync(samplesPath, 'utf8'),
  ) as SampleMessage[];

  await resetDemoTables();

  const salesCookie = await login(apiUrl, 'sales@oneinbox.demo', 'DemoPass123!');

  // 1. As sales, post sample message 1 (AI call #1)
  const post1Res = await fetch(`${apiUrl}/inbox/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: salesCookie },
    body: JSON.stringify(samples[0]),
  });
  const post1Json = (await post1Res.json()) as { drafts: DraftResponse[] };
  const salesDraft = post1Json.drafts?.[0];
  check(
    '1. Sales posts sample message 1',
    post1Res.ok &&
      Boolean(salesDraft) &&
      salesDraft.department === 'sales' &&
      salesDraft.questions.length > 0,
    salesDraft
      ? `draft=${salesDraft.id}, status=${salesDraft.status}, q=${salesDraft.questions.length}`
      : `status=${post1Res.status}`,
  );

  if (!salesDraft) {
    throw new Error('Cannot continue without salesDraft');
  }

  // 2. Try approve before answering -> expect 409 with open questions
  const approve1Res = await fetch(
    `${apiUrl}/inbox/drafts/${salesDraft.id}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: salesCookie },
      body: JSON.stringify({}),
    },
  );
  const approve1Body = (await approve1Res.json()) as { questions?: string[] };
  check(
    '2. Approve with open questions returns 409',
    approve1Res.status === 409 &&
      Array.isArray(approve1Body.questions) &&
      approve1Body.questions.length > 0,
    `http=${approve1Res.status}, open_q=${approve1Body.questions?.length ?? 0}`,
  );

  // 3. Answer the installment question (AI call #2)
  await sleep(8000);
  const answerRes = await fetch(
    `${apiUrl}/inbox/drafts/${salesDraft.id}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: salesCookie },
      body: JSON.stringify({
        answers: salesDraft.questions.map((q) => ({
          question: q,
          answer: 'monthly installments',
        })),
      }),
    },
  );
  const answeredDraft = (await answerRes.json()) as DraftResponse;
  check(
    '3. Answer installment question resolves open questions',
    answerRes.ok &&
      answeredDraft.questions.length === 0 &&
      answeredDraft.status === 'pending',
    `http=${answerRes.status}, status=${answeredDraft.status}, q=${answeredDraft.questions.length}`,
  );

  // 4. Approve -> expect success, records count 1
  const approve2Res = await fetch(
    `${apiUrl}/inbox/drafts/${salesDraft.id}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: salesCookie },
      body: JSON.stringify({ note: 'Verified sales booking' }),
    },
  );
  const countsAfterApprove = await countTableRows();
  check(
    '4. Approve succeeds and records count is 1',
    approve2Res.ok && countsAfterApprove.records === 1,
    `http=${approve2Res.status}, records=${countsAfterApprove.records}`,
  );

  // 5. Approve again -> expect 409, records count still 1
  const approve3Res = await fetch(
    `${apiUrl}/inbox/drafts/${salesDraft.id}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: salesCookie },
      body: JSON.stringify({}),
    },
  );
  const countsAfterSecondApprove = await countTableRows();
  check(
    '5. Second approve returns 409 and records count stays 1',
    approve3Res.status === 409 && countsAfterSecondApprove.records === 1,
    `http=${approve3Res.status}, records=${countsAfterSecondApprove.records}`,
  );

  // 6. As finance, try to approve Sales draft -> expect 403
  const financeCookie = await login(
    apiUrl,
    'finance@oneinbox.demo',
    'DemoPass123!',
  );
  const crossDeptRes = await fetch(
    `${apiUrl}/inbox/drafts/${salesDraft.id}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: financeCookie },
      body: JSON.stringify({}),
    },
  );
  check(
    '6. Finance approving Sales draft returns 403',
    crossDeptRes.status === 403,
    `http=${crossDeptRes.status}`,
  );

  // 7. Post one more message (finance late-fee claim), edit a field, check audit_log, then reject
  await sleep(8000);
  const post2Res = await fetch(`${apiUrl}/inbox/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie: financeCookie },
    body: JSON.stringify({
      channel: 'whatsapp',
      sender: '+92-300-5550133',
      text: 'Salam, plot A-133. Maine 5 Dec ko installment jama karwa di thi phir bhi late fee lagi hai.',
    }),
  });
  const post2Json = (await post2Res.json()) as { drafts: DraftResponse[] };
  const financeDraft =
    post2Json.drafts?.find((d) => d.department === 'finance') ??
    post2Json.drafts?.[0];
  check(
    '7. Second message created finance draft with late-fee timing flag',
    post2Res.ok &&
      Boolean(financeDraft) &&
      financeDraft.flags.some((f) => /Paid \d+ days after the due date/i.test(f)),
    financeDraft
      ? `draft=${financeDraft.id}, flags=${financeDraft.flags.length}`
      : `http=${post2Res.status}`,
  );

  if (!financeDraft) {
    throw new Error('Cannot continue without financeDraft');
  }

  // 8. Edit a field (no AI) and check audit_log row exists
  const editedSummary = 'Updated summary: A-133 5 Dec installment late fee review';
  const patchRes = await fetch(
    `${apiUrl}/inbox/drafts/${financeDraft.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', cookie: financeCookie },
      body: JSON.stringify({
        fields: { summary: editedSummary },
      }),
    },
  );
  const auditRes = await db.execute(sql`
    SELECT id, action, before, after FROM audit_log
    WHERE action = 'draft.edit' AND entity_id = ${financeDraft.id}
    ORDER BY id DESC LIMIT 1
  `);
  const auditRow = auditRes.rows[0] as
    | { id: number; action: string; before: unknown; after: unknown }
    | undefined;
  check(
    '8. Edit field updates draft without AI and writes audit_log',
    patchRes.ok && Boolean(auditRow?.before) && Boolean(auditRow?.after),
    `http=${patchRes.status}, audit_id=${auditRow?.id ?? 'none'}`,
  );

  // 9. Reject with reason -> expect status rejected and no new record
  const rejectRes = await fetch(
    `${apiUrl}/inbox/drafts/${financeDraft.id}/reject`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: financeCookie },
      body: JSON.stringify({ reason: 'Late fee valid (paid 4 days late)' }),
    },
  );
  const rejectedDraft = (await rejectRes.json()) as DraftResponse;
  const countsAfterReject = await countTableRows();
  check(
    '9. Reject sets status rejected and creates no record',
    rejectRes.ok &&
      rejectedDraft.status === 'rejected' &&
      countsAfterReject.records === 1,
    `http=${rejectRes.status}, status=${rejectedDraft.status}, records=${countsAfterReject.records}`,
  );

  // 10. Check GET /records and GET /inbox/messages department scoping
  const salesRecordsRes = await fetch(`${apiUrl}/records`, {
    headers: { cookie: salesCookie },
  });
  const salesRecords = (await salesRecordsRes.json()) as Array<{
    id: number;
    approved_by_name: string;
  }>;
  const financeRecordsRes = await fetch(`${apiUrl}/records`, {
    headers: { cookie: financeCookie },
  });
  const financeRecords = (await financeRecordsRes.json()) as unknown[];
  check(
    '10. GET /records is department-scoped and includes approver name',
    salesRecordsRes.ok &&
      salesRecords.length === 1 &&
      Boolean(salesRecords[0]?.approved_by_name) &&
      financeRecordsRes.ok &&
      financeRecords.length === 0,
    `sales=${salesRecords.length} (${salesRecords[0]?.approved_by_name ?? '-'}), finance=${financeRecords.length}`,
  );

  // 11. Run db:reset-demo at the end and verify demo tables cleared while seed tables untouched
  await resetDemoTables();
  const countsAfterReset = await countTableRows();
  check(
    '11. db:reset-demo clears demo tables and leaves seed data intact',
    countsAfterReset.records === 0 &&
      countsAfterReset.drafts === 0 &&
      countsAfterReset.messages === 0 &&
      countsAfterReset.audit_log === 0 &&
      countsAfterReset.plots === 40 &&
      countsAfterReset.owners === 25 &&
      countsAfterReset.dealers === 5 &&
      countsAfterReset.installments === 42 &&
      countsAfterReset.users === 7,
    JSON.stringify(countsAfterReset),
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
