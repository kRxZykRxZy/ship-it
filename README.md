# Ship It

**Your app runs on your own infrastructure from the first prompt.**

Describe an app, watch it run, and end up with:
- **Code** in your own GitHub repository (private by default)
- **Hosting** on your own Cloudflare (or Netlify, or Render) account
- **Data** in your own Supabase project

Generated apps have **no Ship It SDK, proxy, hosted database or tracking
script**. If you delete your Ship It account — or Ship It shuts down — your app
keeps running and can still be edited and deployed without us.

## Stack

- **Client:** Vite, React, TypeScript, Tailwind, Lucide
- **Server:** Node.js (current LTS), TypeScript, Hono — one process serves the
  SPA at `/`, the API at `/api` and (later) webhooks. No separate frontend host.
- **Data:** Supabase (Postgres + Auth + RLS) in production, SQLite via
  `node:sqlite` in development.
- **Tests:** Vitest (unit/integration), Playwright (later phases).
- **Validation:** Zod.

## Repository layout (npm workspaces)

```
server/    Hono backend + providers (mock/real) + database drivers
client/    Vite + React frontend
shared/    Types, plans, credit math shared by client and server
templates/vite-react-supabase/   Generated-app template (added in later phases)
```

## Get started (mock mode, no accounts, no keys)

```bash
npm install
npm run dev        # starts everything on one command (Vite runs inside the server)
```

Open http://localhost:3000. Sign in with **Continue as test user**. All
providers are mocked, so everything runs without accounts or keys.

> `npm run dev` needs **no `.env`**. `SESSION_SECRET` and `ENCRYPTION_KEY` are
> generated in memory in development; they're required in production.

## Commands

```bash
npm run dev            # dev: Vite middleware inside the server, one command
npm run build          # build shared → client → server
npm start              # production: serves client/dist + API from one process
npm run typecheck      # typecheck all workspaces
npm test               # run all tests (Vitest)
```

For production you first set a real `.env` (see below and `.env.example`), then:

```bash
npm run build
NODE_ENV=production npm start
```

## Provider modes

Each integration is behind an interface with a real and a mock implementation:

| Variable | mock (default) | real |
| --- | --- | --- |
| `AUTH_PROVIDER` | test user | supabase |
| `DB_DRIVER` | sqlite | supabase |
| `GITHUB_PROVIDER` | in-memory repos | github (GitHub App) |
| `HOSTING_PROVIDER` | simulated | live (Cloudflare/Netlify/Render) |
| `SUPABASE_CONNECT_PROVIDER` | simulated | supabase (user's project) |
| `AI_PROVIDER` | canned | openai_compatible |
| `BILLING_PROVIDER` | fake checkout | whop |

**The server refuses to start in production if any mock provider is on.**

## Environment variables

See `.env.example` for the full list and where each value comes from. Two rules:
1. Only `VITE_*` values are ever sent to the browser.
2. Only the variables your chosen providers need are required; the rest default.

## Phase status

This repository is built in phases and committed at the end of each:

- **Phase 1 (done):** Skeleton, Zod environment validation, mock providers,
  database layer, sign-in (mock + Supabase), sessions/CSRF/rate-limit, server
  serving SPA + API + Vite-in-dev, and the client shell (landing, pricing,
  sign-in, connections checklist, projects, builder shell, settings).
- **Phase 2:** Projects, generation and browser preview.
- **Phase 3:** GitHub App, commits, undo, ZIP download.
- **Phase 4:** Publishing to Cloudflare, Netlify and Render.
- **Phase 5:** Supabase connection, migrations, agent tools.
- **Phase 6:** Plans, Whop billing and limits.
- **Phase 7:** Hardening plus a click-by-click README.

## Decisions

Engineering decisions and deviations from the brief are tracked in
[DECISIONS.md](./DECISIONS.md).