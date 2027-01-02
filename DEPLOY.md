# Deploying One Inbox to Vercel + Neon

One Inbox deploys as **two separate Vercel projects** from this single pnpm monorepo, backed by **one Neon PostgreSQL database**.

Because `apps/web` proxies `/api/*` to `apps/api` via Next.js `rewrites()` and verifies sessions server-side via `API_URL`, auth cookies remain same-origin on the web domain and no CORS configuration is required in production.

---

## 1. Prepare Neon PostgreSQL and run migrations + seed

1. Create a Neon project (PostgreSQL 17) and copy the pooled or direct connection string containing `?sslmode=require`.
2. From the repository root on your laptop, set `DATABASE_URL` in your shell environment and run migrations and seed (`DATABASE_URL` in the shell takes precedence over `.env`):

```powershell
$env:DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
pnpm install
pnpm db:migrate
pnpm db:seed
```

On bash/zsh:

```bash
export DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
pnpm install
pnpm db:migrate
pnpm db:seed
```

---

## 2. Project 1: API (`apps/api` — NestJS)

Create a new Vercel project connected to this repository with these settings:

| Setting | Value |
| --- | --- |
| **Framework Preset** | NestJS |
| **Root Directory** | `apps/api` |
| **Node.js Version** | `22.x` (or higher; `"engines": { "node": ">=22" }` is set) |
| **Install Command** | `pnpm install --frozen-lockfile` |
| **Build Command** | `pnpm --filter @one-inbox/shared build && pnpm --filter @one-inbox/api build` |
| **Entry Point** | `src/main.ts` (auto-detected by Vercel NestJS builder) |

### Environment variables (`apps/api`)

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Your Neon PostgreSQL connection string (`...?sslmode=require`) |
| `JWT_SECRET` | Long random secret (e.g. 32+ random hex bytes) |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Your Gemini API key |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `MCP_TOKEN` | Long random secret for `/mcp` |

Deploy `apps/api` first and note its production URL (for example, `https://one-inbox-api.vercel.app`). Verify `GET https://<api-domain>/health` returns `{"ok":true,"db":"ok"}`.

---

## 3. Project 2: Web (`apps/web` — Next.js)

Create a second Vercel project connected to the same repository with these settings:

| Setting | Value |
| --- | --- |
| **Framework Preset** | Next.js |
| **Root Directory** | `apps/web` |
| **Node.js Version** | `22.x` (or higher; `"engines": { "node": ">=22" }` is set) |
| **Install Command** | `pnpm install --frozen-lockfile` |
| **Build Command** | `pnpm --filter @one-inbox/shared build && pnpm --filter @one-inbox/web build` |

### Environment variables (`apps/web`)

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `API_URL` | `https://one-inbox-api.vercel.app` (no trailing slash) |

> **Important:** Next.js reads `API_URL` in `next.config.mjs` **at build time** to bake the `/api/:path*` rewrite destination. Whenever you change `API_URL`, trigger a new deployment of `apps/web`.

---

## 4. Verification after deployment

1. Open `https://<web-domain>/api/health` in a browser — confirm `{"ok":true,"db":"ok"}`.
2. Open `https://<web-domain>/login`, click a demo account, and sign in.
3. Confirm the `one_inbox_token` cookie is set with `HttpOnly`, `SameSite=Lax`, and `Secure` on the web domain.
