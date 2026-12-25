import fs from 'node:fs';
import path from 'node:path';
import { loadEnv } from './env';

loadEnv();

interface SampleMessage {
  channel: string;
  sender?: string;
  text: string;
}

export interface DraftSummary {
  id: number;
  department: string;
  fields: {
    plot?: string | null;
    personName?: string | null;
    dealer?: string | null;
    amounts?: Array<{
      label: string;
      amount_pkr?: number;
      value: number;
      unit: string;
    }>;
  };
  questions: string[];
  flags: string[];
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resolveRepoFile(relativePath: string): string {
  const candidates = [
    path.resolve(process.cwd(), relativePath),
    path.resolve(process.cwd(), '../..', relativePath),
    path.resolve(__dirname, '../../..', relativePath),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Could not find ${relativePath}`);
}

export function printDraftCompact(draft: DraftSummary): void {
  const plot = draft.fields.plot ?? '-';
  const person = draft.fields.personName ?? '-';
  const amountsList =
    draft.fields.amounts && draft.fields.amounts.length > 0
      ? draft.fields.amounts
          .map(
            (a) =>
              `${a.label}: ${
                typeof a.amount_pkr === 'number'
                  ? `${a.amount_pkr.toLocaleString('en-US')} PKR`
                  : `${a.value} ${a.unit}`
              }`,
          )
          .join(', ')
      : 'none';

  console.log(
    `[${draft.department}] plot=${plot} | person=${person} | amounts=${amountsList} | q=${draft.questions.length} | flags=${draft.flags.length}`,
  );
  for (const q of draft.questions) {
    console.log(`  Q: ${q}`);
  }
  for (const f of draft.flags) {
    console.log(`  F: ${f}`);
  }
}

async function run(): Promise<void> {
  const apiUrl =
    process.env.API_URL || `http://localhost:${process.env.PORT ?? 3001}`;
  const samplesPath = resolveRepoFile('samples/messages.json');
  const sampleMessages = JSON.parse(
    fs.readFileSync(samplesPath, 'utf8'),
  ) as SampleMessage[];

  const loginRes = await fetch(`${apiUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@oneinbox.demo',
      password: 'AdminPass123!',
    }),
  });

  if (!loginRes.ok) {
    throw new Error(`Login failed (${loginRes.status}): ${await loginRes.text()}`);
  }

  const cookieHeader = loginRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

  if (!cookieHeader) {
    throw new Error('No auth cookie returned from /auth/login');
  }

  const allDrafts: DraftSummary[] = [];

  for (let i = 0; i < sampleMessages.length; i++) {
    const msg = sampleMessages[i];
    const postRes = await fetch(`${apiUrl}/inbox/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        cookie: cookieHeader,
      },
      body: JSON.stringify(msg),
    });

    if (!postRes.ok) {
      throw new Error(
        `Sample ${i + 1} failed (${postRes.status}): ${await postRes.text()}`,
      );
    }

    const payload = (await postRes.json()) as { drafts: DraftSummary[] };
    allDrafts.push(...payload.drafts);

    if (i < sampleMessages.length - 1) {
      await sleep(8000);
    }
  }

  for (const draft of allDrafts) {
    printDraftCompact(draft);
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
