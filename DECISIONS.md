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

## Not done yet (future phases)
- GitHub App (Phase 3), Cloudflare/Netlify/Render adapters (Phase 4), Supabase
  connect + migrations (Phase 5), plans/Whop/limits (Phase 6), hardening +
  README (Phase 7). Real provider implementations intentionally throw in earlier
  phases so mock mode works with no accounts/keys.