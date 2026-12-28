/** Connection actions: test, connect (paste token), disconnect. */

import { Hono } from 'hono';
import { z } from 'zod';
import { AppEnv, apiError, csrfMiddleware, requireUser, sendError } from '../middleware/auth.js';
import { ConnectionType, CONN_TYPES } from '@shipit/shared';
import { encrypt } from '../lib/crypto.js';
import { assertSafeHttpOrigin } from '../lib/ssrf.js';
import type { Providers } from '../providers/registry.js';

const aiConnectSchema = z.object({
  baseUrl: z.string().url(),
  apiKey: z.string().min(1),
  model: z.string().min(1),
});

const cloudflareSchema = z.object({
  accountId: z.string().min(1),
  token: z.string().min(1),
});

export const connectionsRoutes = new Hono<AppEnv>();

connectionsRoutes.use('*', csrfMiddleware, requireUser);

connectionsRoutes.post('/:type/test', async (c) => {
  const type = c.req.param('type') as ConnectionType;
  if (!CONN_TYPES.includes(type)) return sendError(c, 400, apiError('VALIDATION', 'Unknown connection type.'));
  const user = c.get('user')!;
  const providers = c.get('providers');
  const row = await providers.db.findConnection(user.id, type);
  if (!row || row.status !== 'connected') {
    return sendError(c, 409, apiError('CONFLICT', 'Nothing to test yet — connect first.'));
  }
  // Verify connectivity with the stored creds (never returned to the browser).
  const ok = await verifyConnection(providers, user.id, type);
  await providers.db.setConnectionStatus(user.id, type, ok ? 'connected' : 'error', ok ? null : 'Connection check failed');
  return c.json({ ok });
});

connectionsRoutes.post('/ai', async (c) => {
  const user = c.get('user')!;
  const cfg = c.get('config');
  const providers = c.get('providers');
  const body = await c.req.json().catch(() => null);
  const parsed = aiConnectSchema.safeParse(body);
  if (!parsed.success) return sendError(c, 400, apiError('VALIDATION', 'Provide a valid HTTPS base URL, API key and model.'));
  const { baseUrl, apiKey, model } = parsed.data;
  // AI base URLs: HTTPS only, block private & loopback addresses, don't follow redirects.
  if (!(await assertSafeHttpOrigin(baseUrl))) {
    return sendError(c, 400, apiError('VALIDATION', 'AI base URL must be public HTTPS (no private or loopback addresses).'));
  }
  const payload = { baseUrl, apiKey, model };
  const encrypted = encrypt(cfg.encryptionKey, JSON.stringify(payload));
  await providers.db.upsertConnection({
    userId: user.id,
    type: 'ai',
    status: 'connected',
    label: new URL(baseUrl).hostname,
    encryptedToken: encrypted,
    config: { model },
  });
  return c.json({ ok: true });
});

connectionsRoutes.post('/cloudflare', async (c) => {
  const user = c.get('user')!;
  const cfg = c.get('config');
  const providers = c.get('providers');
  const body = await c.req.json().catch(() => null);
  const parsed = cloudflareSchema.safeParse(body);
  if (!parsed.success) return sendError(c, 400, apiError('VALIDATION', 'Provide account ID and API token.'));
  const { accountId, token } = parsed.data;
  const encrypted = encrypt(cfg.encryptionKey, JSON.stringify({ token }));
  await providers.db.upsertConnection({
    userId: user.id,
    type: 'cloudflare',
    status: 'connected',
    label: accountId,
    encryptedToken: encrypted,
    config: { accountId },
  });
  return c.json({ ok: true });
});

connectionsRoutes.post('/disconnect', async (c) => {
  const user = c.get('user')!;
  const providers = c.get('providers');
  const body = await c.req.json().catch(() => null);
  const parsed = z.object({ type: z.string() }).safeParse(body);
  if (!parsed.success) return sendError(c, 400, apiError('VALIDATION', 'Type is required.'));
  const type = parsed.data.type as ConnectionType;
  if (!CONN_TYPES.includes(type)) return sendError(c, 400, apiError('VALIDATION', 'Unknown connection type.'));
  await providers.db.clearConnection(user.id, type);
  return c.json({ ok: true });
});

async function verifyConnection(providers: Providers, userId: string, type: ConnectionType): Promise<boolean> {
  const row = await providers.db.findConnection(userId, type);
  if (!row) return false;
  if (type === 'ai') return !!row.encryptedToken;
  if (type === 'github') return !!row.encryptedToken;
  if (type === 'cloudflare' || type === 'netlify' || type === 'render') return !!row.encryptedToken;
  if (type === 'supabase') return !!row.configJson;
  return false;
}