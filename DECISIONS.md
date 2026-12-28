# Ship It — Decisions Log

This file records engineering decisions and deviations from the brief, per
phase. Everything here is a deliberate, reversible choice.

## Phase 1 — Skeleton, env validation, mock providers, sign-in

- **One process, one repo.** Monorepo with npm workspaces (`server`, `client`,
  `shared`) plus `templates/` and a root `package.json`. The server process
  serves `/`, `/api` and (later) webhooks.
- **Dev integration via `node:http` + Vite middleware.** Instead of wrapping
  Vite through the (fragile) Hono fetch adapter, the entry uses a raw
  `node:http` server: `/api*` goes to Hono, everything else goes to Vite's
  connect middlewares (dev) or a static server with an `index.html` fallback
  (prod). This satisfies “Vite runs as middleware inside the server” and keeps
  body/stream handling correct.
- **`@hono/node-server` not used** for the combined server (replaced by
  `node:http`), though it remains a declared dependency for tests/health checks.
- **node:sqlite** (built-in, experimental) is used for the dev DB. It works
  unflagged on Node 22. Production uses Supabase behind the same `Database`
  interface (real Supabase driver lands in the Supabase phase).
- **Session = signed JWT cookie (HS256, `shipit_session`), SameSite=Lax,
  Secure in prod.** Stateless, so no sessions table. Deleting an account just
  clears the cookie; the user’s repo/site/DB are untouched.
- **CSRF = Origin allow-list check** for mutating methods, plus SameSite=Lax.
  Robust for a same-origin SPA; no extra cookie state to leak.
- **Rate limiting** is an in-memory sliding window per (path, IP).
- **AUTH provider unifies mock + Supabase**: the browser performs Supabase Auth
  (magic link / GitHub OAuth) and POSTs its session token to
  `/api/auth/session`, which the server verifies via `auth.getUser` with the
  secret key. Mock mode uses a “Continue as test user” button that hits the
  same endpoint. Login only identifies the user — no repo scopes.
- **Provider interfaces** with mock/reals: `auth`, `ai`, `github`, `hosting`
  (`DeployAdapter` + `StackTemplate`), `supabase-connect`, `billing`. Real
  implementations throw a clear “not wired in this phase” until their phase.
- **Plan/credit math lives in `shared`** so the pricing page and the server
  enforce identical rules. System prompt and cached tokens are excluded from
  credit billing in `shared/src/credits.ts`.
- **AI base URL SSRF guard**: HTTPS only, block private/loopback literals, and
  resolve hostnames (DNS) rejecting private/loopback. No redirect following.
  A cheap sync check is used in mock tests.
- **Production guard**: `loadConfig` refuses to start if any mock provider is
  active while `NODE_ENV=production`.
- **`.env.example`** documents where each value comes from; only `SESSION_SECRET`
  and `ENCRYPTION_KEY` are required in production. In development/test they are
  auto-generated in memory so `npm run dev` boots with no `.env` at all
  (mock mode, no accounts, no keys).
- **`node:sqlite` shim**: Vitest cannot externalize the (newer) `node:sqlite`
  built-in, so the DB driver imports it through `sqlite-native.ts` using
  `createRequire`. Real runtime still loads the native module; tests work.
- **Streaming request bodies**: the node http → fetch adapter sets
  `duplex: 'half'` for body requests (required by undici). Verified with a full
  HTTP sign-in flow against a live mock server.
- **Test/build split**: `*.test.ts` files are excluded from the server/shared
  `tsconfig` build and are run only by Vitest, so `npm run build` stays clean.
- **Layout uses `<Outlet/>`** (react-router) rather than `children` for the
  shell route so the typechecker and router agree.
- **Dev preview second‑origin**: `npm run dev` opens a second `http` listener on
  `PREVIEW_ORIGIN` (same process) serving a placeholder preview page that carries
  no Ship It cookies/tokens. Production serves `/preview.html` from the same
  process. Real preview (esbuild‑wasm worker + sandboxed iframe) lands in Phase 2.
- **Phase‑1 test coverage**: Vitest suite now covers shared credit math, AES‑GCM
  crypto round‑trip, SQLite CRUD (users/connections/usage/delete), and app smoke
  tests asserting unknown `/api/*` → 404 JSON, unknown non‑API → index.html,
  CSRF, plan limits and production mock‑provider refusal (verified via a live
  `npm run dev` run and a `NODE_ENV=production` start).

## Dependency / security note (Phase 1, updated after triage)

- Upgraded `react-router-dom` to the patched **v7** line (open-redirect/ReDoS
  advisories). Our routing uses the stable `Routes/Route/Outlet/Link/NavLink`
  APIs, so the client still typechecks and builds.
- Upgraded **`zod` to v4.6.7** (memory-exhaustion advisory). Only fallout was
  `z.string().url()` → `z.url()` in `routes/connections.ts`. Typecheck + 27
  tests green.
- Verified `npm audit`. Remaining findings are **dev/test‑only** or on inputs we
  bound strictly, and are tracked here so they don't slip:
  - `vitest`/`@vitest/mocker`/`tinypool` (test runner only, never shipped). The
    fix (`vitest@5`) requires `vite@>=6`, a cascading breaking change; reverted
    to `vitest@2` and deferred. Residual risk is confined to our own test
    execution (no untrusted worker options).
  - `vite`/`esbuild` dev‑server advisory (moderate): our dev server binds to
    localhost; production serves pre‑built static assets. Upgrade path:
    `vite@8` (breaking), deferred.
- Removed the unused `@hono/node-server` dependency.

## Phase 2 — projects, generation and preview

- **Template** `templates/vite-react-supabase/`: Vite + React + TS + Tailwind +
  `@supabase/supabase-js`, auth-ready, with a README explaining how to run and
  deploy without Ship It. RLS + policies in `supabase/migrations/0001_init.sql`.
- **StackTemplate** scaffolding (`server/src/stacks/vite-react-supabase.ts`)
  reads the template dir into a project’s virtual FS; project name is
  slugified into `package.json` and the title.
- **Structured file ops** (`shared/src/files.ts`): `create`/`replace`/`delete`
  validated against the write allowlist (only `src/`, `public/`, `index.html`,
  `supabase/migrations/`) and a pinned-version dependency allowlist. Workflows,
  deploy config, Vite config and package scripts are hard-locked.
- **Model output**: parsed from JSON via Zod (`lib/fileops-schema.ts`,
  tolerates markdown fences / trailing JSON), validated, and feed-back-retried
  up to 3× before surfacing the error to the user.
- **AI provider**: a real OpenAI-compatible client (plain fetch, `stream:false`,
  `redirect:'error'`, no redirect-following) and a deterministic mock that emits
  valid file ops with no keys. Per-request routing: user’s own key first
  (never spends credits), then platform AI on paying plans.
- **Endpoints**: `POST /api/projects/:id/generate`, `GET …/source` (template +
  applied revisions), `…/messages`, `…/revisions`. Each accepted change is a
  revision; the prompt-message commit is done in the GitHub phase.
- **Preview**: `server/src/preview/previewPage.ts` served on `PREVIEW_ORIGIN`
  by the same process (`/preview` or preview-host, dev + prod). It bundles the
  app in a Web Worker with **esbuild-wasm** (from esm.sh), resolves bare imports
  to esm.sh, renders in a sandboxed iframe, and posts `ready`/`error` back.
  The Ship It app only trusts messages whose origin equals the app origin, and
  posts only to the preview origin. No cookies or tokens on the preview origin.
- **Builder UI**: chat left, live preview right (on the separate origin), Code
  and Changes tabs, Publish button (wire-up lands in the publishing phase).
- Fixed a snake/camel mapper bug for revisions (same class as the earlier usage
  bug) and added round-trip tests to lock it down.

## Phase 3 (started) — GitHub commits, undo, ZIP download

- **ZIP download** (`GET /api/zip/:id`): rebuilds the project source (template
  scaffold + applied revisions) and returns a real `.zip` via `fflate` (MIT).
  A "ZIP" button in the builder downloads it. This is the most testable core of
  the self-hosting promise and is covered by an app smoke test (valid `PK\x03\x04`).
- **Commit per accepted change** (`POST /api/projects/:id/commit`): commits each
  still-uncommitted revision to the user's repo; the commit message is the user
  prompt, recorded on the revision (`commit_sha`). Mock repo provider is used in
  mock mode; the real GitHub App provider swaps in with credentials.
- **Undo / revert** (`POST …/revisions/:revId/revert`): issues a revert commit
  and records a reversal revision so the reconstructed source reflects it.
- **Builder UI**: added Commit and ZIP actions; changes tab shows each revision
  with its commit id, and chat streams generation progress.
- The real GitHub App OAuth + token flow is deferred until credentials are
  available; mock-mode behavior and adapter code are complete and tested.

## Not done yet (future phases)
- GitHub App (Phase 3), Cloudflare/Netlify/Render adapters (Phase 4), Supabase
  connect + migrations (Phase 5), plans/Whop/limits (Phase 6), hardening +
  README (Phase 7). Real provider implementations intentionally throw in earlier
  phases so mock mode works with no accounts/keys.