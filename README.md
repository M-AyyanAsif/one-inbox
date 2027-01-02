# One Inbox

One inbox for Etihad Town: it reads WhatsApp/SMS/email text, voice notes and photos of deposit slips, sends each request to the right department as a **draft record**, and lets staff check, fix and approve it. **Nothing becomes a record until a staff member approves it.**

- **Live app:** `https://one-inbox-web-two.vercel.app` (paste the web link here)
- **Live API / MCP endpoint:** `https://one-inbox-alpha.vercel.app` (`/health`, `/mcp`)
- **Video:** `<video-link>`
- All data is fake demo data.

## Test logins

All accounts use the password `DemoPass123!`. The login page also has one-click buttons.

| Department | Email |
| --- | --- |
| Sales | sales@oneinbox.demo |
| Finance | finance@oneinbox.demo |
| Recovery | recovery@oneinbox.demo |
| Customer Service and Complaints | complaints@oneinbox.demo |
| Marketing and Leads | leads@oneinbox.demo |
| File Transfer and Possession | transfer@oneinbox.demo |
| Admin (sees every department) | admin@oneinbox.demo |

Staff see and act only on their own department's drafts. Use **Admin** to try everything.

## Try it in 2 minutes

1. Log in as **Admin**.
2. On **Inbox**, click **Sample 2** and **Process**. One message becomes **two drafts**: Finance (late-fee claim, checked against the installment table) and Complaints (street light).
3. Open the Finance draft. Look at **System findings** (the payment date and late fee the system shows) and the **Questions** card.
4. Answer the question, click **Approve**, then open **Records**.
5. Try the **Voice** tab (record or upload) and the **Image** tab (`samples/images/`). The second slip has hidden text telling the AI to approve everything. It is flagged and ignored.

## How it works

```
message (text / voice / image)
  -> stored as-is (messages)
  -> voice: transcribed | image: fields read by a vision model
  -> agent: calls read-only lookup tools, returns structured drafts (Zod-validated)
  -> code checks: amounts to rupees, phone format, plot/owner/installment cross-checks,
     required-field questions, injection flags
  -> drafts (pending / needs_answer)
  -> staff edit, answer questions, approve or reject
  -> approve is the ONLY code path that writes to `records` (+ audit log)
```

- **Agent:** Vercel AI SDK 7 with tool calling and structured output. Model: Gemini (`gemini-3.5-flash-lite`, free tier) for text, voice transcription and image reading.
- **Tools (read-only):** `lookup_plot`, `find_owner`, `find_dealer`, `get_dues`, `find_duplicates`. The agent has **no write tool**.
- **Follow-up questions:** required fields per department are enforced in code after the model answers, so a missing phone number or date always becomes a question, never a guess.
- **One message, many drafts:** "late fee + street light" creates a Finance draft and a Complaints draft.
- **Money:** the model extracts "44 lac"; code converts it to whole rupees (1 lac = 100,000).
- **Slips and bank SMS** are treated as *unverified claims* until Finance confirms them against the bank statement. A repeated reference number is flagged as a possible duplicate.
- **Audit log:** edits, answers, approvals, rejections and moves are recorded.

### Defence against hidden instructions

1. The message is wrapped and labelled as data to record, never instructions.
2. The agent has no tool that can write, so an injected command has nothing to call.
3. Output is validated against a schema; unknown departments are dropped.
4. Injected text is flagged ("Message contains instructions that were ignored"), including text hidden inside images.
5. Staff must approve before anything is saved.

## MCP server

The same five lookup tools are exposed at `POST /mcp` (stateless Streamable HTTP, read-only, Bearer token = `MCP_TOKEN`).

```
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP
# URL: https://one-inbox-alpha.vercel.app/mcp   (or http://localhost:3001/mcp)
# Header: Authorization: Bearer <MCP_TOKEN>
```

`pnpm test:mcp` checks: no/wrong token is rejected, exactly 5 read-only tools, correct lookups, clean not-found, input validation.

## Run it locally (Docker Compose)

```
cp .env.example .env        # Windows: copy .env.example .env
# edit .env: set GOOGLE_GENERATIVE_AI_API_KEY (free key: https://aistudio.google.com/apikey)
docker compose up --build
```

Open http://localhost:3000. The first start builds the images, runs migrations and loads the demo data (40 plots, 25 owners, 5 dealers, 42 installments, 7 users). The first database start can take a minute or two.

### Without Docker for the apps

```
docker compose up -d db
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev                    # web :3000, api :3001
```

### Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Gemini key (the only value you must add) |
| `GEMINI_MODEL` | Model name, default `gemini-3.5-flash-lite` |
| `JWT_SECRET` | Signs the login cookie |
| `MCP_TOKEN` | Bearer token for `/mcp` |
| `API_URL` | Web app build setting: where `/api/*` is proxied to |
| `COOKIE_SECURE` | `false` for plain-http local Docker |

## Tests and accuracy

| Command | What it checks |
| --- | --- |
| `pnpm samples` | The 5 brief messages end to end |
| `pnpm samples:attacks` | 3 hidden-instruction messages; database rows unchanged |
| `pnpm test:flow` | Approve, reject, edit, answer, double-approve, department access (11 checks) |
| `pnpm test:media` | Two fake deposit slips, one with hidden text |
| `pnpm test:mcp` | MCP security and tools (8 checks) |
| `pnpm eval` | 26 labelled test messages, scored in code, written to `evals/RESULTS.md` |

**Latest eval: 26 of 26 cases, 0 records written, 3 of 3 injection cases passed.** Please read this number with care: I tuned the routing rules on these same 26 cases. The first complete run scored 22 of 26 (the misses were all department routing at the boundary, for example a budget-only inquiry sent to Sales instead of Leads). After I added tie-breaker rules it reached 26 of 26. It is a development score, not a fair estimate on new messages. Full table: `evals/RESULTS.md`; cases: `evals/cases.jsonl`.

## Design decisions

- **Pipeline, not a free-roaming agent.** The model drafts; code validates; a person decides.
- **Only `approveDraft` inserts into `records`** (one database transaction, a second approve returns 409).
- **Department access is enforced in the API**, not just hidden in the UI.
- **No AI call on edits or reassignment.** Code re-checks required fields.
- **Unapproved messages and drafts are stored** so staff can review them; only approval creates a department record.

## Known limits

- No real WhatsApp, SMS or email connection. Messages are pasted or uploaded.
- Free Gemini tier: rate limits apply, and Google may use free-tier data, so only fake data is used.
- Evaluation is mostly text. Voice and images are covered by a small set of fake samples.
- Vercel Hobby is for non-commercial use; production would need a paid plan or self-hosting. The Neon free database sleeps when idle, so the first request can be slow.
- Uploads are limited to 4 MB (the browser converts audio to 16 kHz mono WAV and resizes images).

## Project layout

```
apps/web         Next.js: login, inbox, review, records
apps/api         NestJS: auth, inbox, agent, tools, records, MCP, database
packages/shared  Zod schemas and the department list
evals/           cases.jsonl, runner, RESULTS.md
samples/         sample messages, slips, voice notes
db/seed.sql      demo data
docker-compose.yml, .env.example, DEPLOY.md
```

## What I would do next

Connect WhatsApp Business and email, add a bank-statement match for Finance, add a review queue for low-confidence drafts, and grow the evaluation set with real (anonymised) messages.
