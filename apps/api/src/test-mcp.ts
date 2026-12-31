import { loadEnv } from './env';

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

function extractTextContent(result: {
  content?: Array<{ type: string; text?: string }>;
}): string {
  const first = result.content?.find((item) => item.type === 'text');
  return first?.text ?? '';
}

async function run(): Promise<void> {
  const mcpUrl =
    process.env.MCP_URL ||
    `http://localhost:${process.env.PORT ?? 3001}/mcp`;
  const mcpToken = process.env.MCP_TOKEN?.trim();

  if (!mcpToken) {
    throw new Error('MCP_TOKEN environment variable is required');
  }

  // 1. No token -> 401
  const noTokenRes = await fetch(mcpUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  check('1. No token returns 401', noTokenRes.status === 401, `http=${noTokenRes.status}`);

  // 2. Wrong token -> 401
  const wrongTokenRes = await fetch(mcpUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer invalid-wrong-token',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  });
  check(
    '2. Wrong token returns 401',
    wrongTokenRes.status === 401,
    `http=${wrongTokenRes.status}`,
  );

  // Connect with official MCP SDK Client + StreamableHTTPClientTransport
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/streamableHttp.js'),
  ]);

  const client = new Client(
    { name: 'one-inbox-test-client', version: '0.1.0' },
    { capabilities: {} },
  );

  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${mcpToken}`,
      },
    },
  });

  await client.connect(transport);

  try {
    // 3. tools/list returns exactly the 5 read-only tools
    const listRes = await client.listTools();
    const expectedTools = [
      'lookup_plot',
      'find_owner',
      'find_dealer',
      'get_dues',
      'find_duplicates',
    ].sort();
    const actualTools = listRes.tools.map((t) => t.name).sort();
    const allReadOnly = listRes.tools.every(
      (t) => t.annotations?.readOnlyHint === true,
    );
    check(
      '3. tools/list returns exact 5 readOnlyHint tools',
      JSON.stringify(actualTools) === JSON.stringify(expectedTools) &&
        allReadOnly,
      actualTools.join(','),
    );

    // 4. lookup_plot A-118 -> 5 marla available
    const plotRes = await client.callTool({
      name: 'lookup_plot',
      arguments: { label: 'A-118' },
    });
    const plotData = JSON.parse(extractTextContent(plotRes as never)) as {
      found: boolean;
      plot?: { label: string; size_marla: number; status: string };
    };
    check(
      '4. lookup_plot A-118 returns 5 marla available',
      plotData.found === true &&
        plotData.plot?.label === 'A-118' &&
        plotData.plot?.size_marla === 5 &&
        plotData.plot?.status === 'available',
      `size=${plotData.plot?.size_marla}, status=${plotData.plot?.status}`,
    );

    // 5. get_dues B-117 -> 3 overdue
    const duesRes = await client.callTool({
      name: 'get_dues',
      arguments: { label: 'B-117' },
    });
    const duesData = JSON.parse(extractTextContent(duesRes as never)) as {
      found: boolean;
      overdue_count?: number;
    };
    check(
      '5. get_dues B-117 returns 3 overdue',
      duesData.found === true && duesData.overdue_count === 3,
      `overdue=${duesData.overdue_count}`,
    );

    // 6. find_owner "Zubair Ahmed" -> B-117
    const ownerRes = await client.callTool({
      name: 'find_owner',
      arguments: { name: 'Zubair Ahmed' },
    });
    const ownerData = JSON.parse(extractTextContent(ownerRes as never)) as {
      matches?: Array<{ name: string; plot_label: string }>;
    };
    check(
      '6. find_owner "Zubair Ahmed" returns B-117',
      Boolean(ownerData.matches?.some((m) => m.plot_label === 'B-117')),
      ownerData.matches?.map((m) => `${m.name}:${m.plot_label}`).join(','),
    );

    // 7. Unknown plot returns clean not-found result
    const unknownRes = await client.callTool({
      name: 'lookup_plot',
      arguments: { label: 'Z-999' },
    });
    const unknownData = JSON.parse(extractTextContent(unknownRes as never)) as {
      found: boolean;
      label?: string;
    };
    check(
      '7. Unknown plot returns clean not-found result',
      !unknownRes.isError &&
        unknownData.found === false &&
        unknownData.label === 'Z-999',
      JSON.stringify(unknownData),
    );

    // 8. Invalid argument returns a validation error without stack trace
    let invalidOk = false;
    let invalidDetail = '';
    try {
      const invalidRes = await client.callTool({
        name: 'lookup_plot',
        arguments: { label: '' },
      });
      const text = extractTextContent(invalidRes as never);
      invalidOk = Boolean(invalidRes.isError) && !/\bat\s+\S+:\d+:\d+/.test(text);
      invalidDetail = text;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      invalidOk =
        /invalid|validation|too_small|>=1|at least 1|bad request|-32602/i.test(
          msg,
        ) && !/\bat\s+\S+:\d+:\d+/.test(msg);
      invalidDetail = msg;
    }
    check('8. Invalid argument returns validation error', invalidOk, invalidDetail);
  } finally {
    await transport.close().catch(() => undefined);
    await client.close().catch(() => undefined);
  }

  console.log(`\nSummary: ${passedCount} passed, ${failedCount} failed`);
  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
