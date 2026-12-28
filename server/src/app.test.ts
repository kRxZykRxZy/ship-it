import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { loadConfig, Config } from './config.js';
import { createProviders, Providers } from './providers/registry.js';
import { createApp, AppDeps } from './app.js';
import { Hono } from 'hono';

function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    AUTH_PROVIDER: 'mock',
    DB_DRIVER: 'sqlite',
    SQLITE_PATH: ':memory:',
    GITHUB_PROVIDER: 'mock',
    HOSTING_PROVIDER: 'mock',
    SUPABASE_CONNECT_PROVIDER: 'mock',
    AI_PROVIDER: 'mock',
    BILLING_PROVIDER: 'mock',
    ...overrides,
  });
}

let providers: Providers;
let deps: AppDeps;
let app: Hono;

beforeAll(async () => {
  providers = createProviders(testConfig());
  deps = { config: testConfig(), db: providers.db, providers };
  app = createApp(deps, async () => new Response('index', { status: 200 }));
});

afterAll(async () => {
  await providers.db.close();
});

let cookie = '';
function setCookieHeaders(res: Response): string {
  const sc = res.headers.getSetCookie?.() ?? [];
  if (sc.length > 0) {
    return sc.map((h) => h.split(';')[0]).join('; ');
  }
  const single = res.headers.get('set-cookie');
  if (!single) return '';
  return single.split(';')[0];
}

beforeEach(() => {
  cookie = '';
});

async function signInMock(): Promise<void> {
  const res = await app.request('/api/auth/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
    body: JSON.stringify({ provider: 'mock' }),
  });
  expect(res.status).toBe(200);
  cookie = setCookieHeaders(res);
  expect(cookie).toContain('shipit_session');
}

describe('mock-mode auth', () => {
  it('identifies a test user and sets a session cookie', async () => {
    await signInMock();
    const me = await app.request('/api/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    const body = await me.json();
    expect(body.user.email).toBe('test@example.com');
    expect(body.user.planId).toBe('free');
    expect(Array.isArray(body.connections)).toBe(true);
    // GitHub should be flagged as needed before the first prompt.
    expect(body.connections.find((c: any) => c.type === 'github').status).toBe('needs_setup');
  });

  it('rejects when unauthenticated', async () => {
    const res = await app.request('/api/me');
    expect(res.status).toBe(401);
  });

  it('blocks cross-origin CSRF on mutating requests', async () => {
    const res = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ provider: 'mock' }),
    });
    expect(res.status).toBe(403);
  });

  it('serves public pricing from shared/plans', async () => {
    const res = await app.request('/api/plans');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.plans.map((p: any) => p.id)).toContain('studio');
  });

  it('returns 404 JSON for unknown API routes', async () => {
    const res = await app.request('/api/nope');
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('NOT_FOUND');
  });

  it('sends unknown non-API paths to the SPA (index.html)', async () => {
    // createApp delegates unknown non-API paths to the frontend handler.
    const res = await app.request('/some/spa/route');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('index');
  });
});

describe('projects', () => {
  it('creates a project and enforces the free-plan limit', async () => {
    await signInMock();
    const create = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Todo app' }),
    });
    expect(create.status).toBe(200);

    const second = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Second' }),
    });
    expect(second.status).toBe(403);
    expect((await second.json()).error.code).toBe('PLAN_LIMIT');
  });
});

describe('connections', () => {
  it('connects an AI key (encrypted at rest) and tests it', async () => {
    await signInMock();
    const conn = await app.request('/api/connections/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test', model: 'gpt-4o-mini' }),
    });
    expect(conn.status).toBe(200);

    const test = await app.request('/api/connections/ai/test', {
      method: 'POST',
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    expect(test.status).toBe(200);
    expect((await test.json()).ok).toBe(true);
  });

  it('rejects a private/loopback AI base URL', async () => {
    await signInMock();
    const res = await app.request('/api/connections/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ baseUrl: 'http://127.0.0.1:9999', apiKey: 'x', model: 'm' }),
    });
    expect(res.status).toBe(400);
  });
});

describe('account deletion', () => {
  it('deletes our data but never touches the rest', async () => {
    await signInMock();
    const del = await app.request('/api/account', {
      method: 'DELETE',
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    expect(del.status).toBe(200);
    // Session is cleared and user no longer resolvable.
    const me = await app.request('/api/me', { headers: { cookie } });
    expect(me.status).toBe(401);
  });
});

describe('zip download (self-hosting promise)', () => {
  it('serves a valid ZIP of the project source', async () => {
    await signInMock();
    const create = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Zip App' }),
    });
    const { id } = (await create.json()).project;
    const gen = await app.request(`/api/projects/${id}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ prompt: 'a tiny app' }),
    });
    expect(gen.status).toBe(200);
    const zip = await app.request(`/api/zip/${id}`, { headers: { cookie } });
    expect(zip.status).toBe(200);
    expect(zip.headers.get('content-type')).toContain('application/zip');
    const bytes = new Uint8Array(await zip.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
  });
});

describe('github commits + revert (Phase 3, mock)', () => {
  it('commits each accepted change to a repo and records the sha', async () => {
    await signInMock();
    // Reset shared state so the fresh user can create a project.
    await app.request('/api/account', { method: 'DELETE', headers: { cookie, origin: 'http://localhost:3000' } });
    cookie = '';
    await signInMock();

    const create = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ name: 'Commit App' }),
    });
    const { id } = (await create.json()).project;
    await app.request(`/api/projects/${id}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie, origin: 'http://localhost:3000' },
      body: JSON.stringify({ prompt: 'build a tracker' }),
    });

    const commit = await app.request(`/api/projects/${id}/commit`, {
      method: 'POST',
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    expect(commit.status).toBe(200);
    const c = await commit.json();
    expect(c.repo).toContain('commit-app');
    expect(c.commits.length).toBeGreaterThanOrEqual(1);

    const revs = (await (await app.request(`/api/projects/${id}/revisions`, { headers: { cookie } })).json()).revisions;
    const committed = revs.find((r: any) => r.commitId);
    expect(committed).toBeTruthy();

    const revert = await app.request(`/api/projects/${id}/revisions/${committed.id}/revert`, {
      method: 'POST',
      headers: { cookie, origin: 'http://localhost:3000' },
    });
    expect(revert.status).toBe(200);
    expect((await revert.json()).revertSha).toBeTruthy();
  });
});

describe('config validation', () => {
  it('refuses to run mock providers in production', () => {
    expect(() =>
      testConfig({ NODE_ENV: 'production', AUTH_PROVIDER: 'mock' }),
    ).toThrow(); // ConfigError
  });

  it('lists missing required providers', () => {
    expect(() =>
      loadConfig({ NODE_ENV: 'production', DB_DRIVER: 'sqlite' }),
    ).toThrow();
  });
});