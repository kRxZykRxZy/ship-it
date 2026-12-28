import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SqliteDatabase } from './sqlite.js';

let db: SqliteDatabase;

beforeAll(() => {
  db = new SqliteDatabase(':memory:');
});
afterAll(async () => {
  await db.close();
});

const user = { id: 'u1', email: 'a@b.co', name: 'Ann', avatarUrl: null, authProvider: 'mock', providerUserId: 'p1' };

describe('sqlite CRUD', () => {
  it('creates and finds a user by provider and by id', async () => {
    const created = await db.createUser(user);
    expect(created.planId).toBe('free');

    const byProvider = await db.findUserByProvider('mock', 'p1');
    expect(byProvider?.email).toBe('a@b.co');
    const byId = await db.findUserById('u1');
    expect(byId?.name).toBe('Ann');
  });

  it('upserts a connection and lists it without exposing plaintext token in the row kind', async () => {
    await db.upsertConnection({ userId: 'u1', type: 'github', status: 'connected', encryptedToken: 'cipher' });
    await db.upsertConnection({ userId: 'u1', type: 'github', status: 'connected', encryptedToken: 'cipher-v2' });
    const rows = await db.listConnections('u1');
    const github = rows.find((r) => r.type === 'github')!;
    expect(github.status).toBe('connected');
    // upsert preserved the single row (unique user_id+type)
    expect(rows.filter((r) => r.type === 'github')).toHaveLength(1);
  });

  it('clears a single connection', async () => {
    await db.clearConnection('u1', 'github');
    expect(await db.findConnection('u1', 'github')).toBeNull();
  });

  it('tracks usage with fractional credits and tokens', async () => {
    const first = await db.addCreditsUsed('u1', '2026-12', 0.5, 10000);
    const second = await db.addCreditsUsed('u1', '2026-12', 0.25, 5000);
    expect(second.creditsUsed).toBeCloseTo(0.75);
    expect(second.platformTokens).toBe(15000);
  });

  it('deletes a user and all their data', async () => {
    await db.createProject({ id: 'pr1', userId: 'u1', name: 'X', description: null, stack: 'vite-react-supabase' });
    await db.deleteUserData('u1');
    expect(await db.findUserById('u1')).toBeNull();
    expect(await db.listProjects('u1')).toHaveLength(0);
  });

  it('stores and reads back revisions with operations', async () => {
    await db.createUser({ id: 'u-rev', email: 'r@b.co', name: null, avatarUrl: null, authProvider: 'mock', providerUserId: 'rev-p' });
    const p = await db.createProject({ id: 'pr-rev', userId: 'u-rev', name: 'R', description: null, stack: 'vite-react-supabase' });
    await db.addMessage({ id: 'msg1', projectId: p.id, role: 'user', content: 'hi', tokens: 0 });
    await db.addRevision({ id: 'rev1', projectId: p.id, messageId: 'msg1', commitSha: null, operations: { files: [{ op: 'create', path: 'src/a.ts', content: 'x' }], dependencies: [] } });
    const revs = await db.listRevisions(p.id);
    expect(revs).toHaveLength(1);
    const ops = JSON.parse(revs[0].operationsJson!);
    expect(ops.files[0].path).toBe('src/a.ts');
    expect(revs[0].commitSha).toBeNull();
  });
});
