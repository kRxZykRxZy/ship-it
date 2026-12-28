/** Authentication routes. Login only identifies the user (no repo access). */

import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { AppEnv, apiError, csrfMiddleware, rateLimit, rateLimiters, sendError, clearSessionCookie } from '../middleware/auth.js';
import { createSession, sessionCookieOptions, SESSION_COOKIE } from '../lib/session.js';
import { setCookie } from 'hono/cookie';

const sessionBody = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('mock'), label: z.string().max(64).optional() }),
  z.object({ provider: z.literal('supabase'), accessToken: z.string().min(1) }),
]);

export const authRoutes = new Hono<AppEnv>();

authRoutes.use('*', csrfMiddleware);

authRoutes.post('/logout', async (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

// Mock-mode only guard is enforced in config (production forbids mock providers).

authRoutes.post('/session', rateLimit(rateLimiters.auth, 'Too many sign-ins. Try again shortly.'), async (c) => {
  const cfg = c.get('config');
  const providers = c.get('providers');
  const parsed = sessionBody.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return sendError(c, 400, apiError('VALIDATION', 'Invalid credentials payload.'));
  }
  const identity = await providers.auth.authenticate(parsed.data);
  if (!identity) {
    return sendError(c, 401, apiError('UNAUTHORIZED', 'Could not verify your identity.'));
  }

  // First sign-in creates the account (identified by provider + provider user id).
  const providerKey = cfg.authProvider === 'mock' ? 'mock' : 'supabase';
  let user = await providers.db.findUserByProvider(providerKey, identity.providerUserId);
  if (!user) {
    user = await providers.db.createUser({
      id: randomUUID(),
      email: identity.email,
      name: identity.name,
      avatarUrl: identity.avatarUrl,
      authProvider: providerKey,
      providerUserId: identity.providerUserId,
    });
  }

  const sessionToken = await createSession(cfg, user.id);
  setCookie(c, SESSION_COOKIE, sessionToken, sessionCookieOptions(cfg));

  return c.json({ ok: true, user: publicUser(user) });
});

export function publicUser(user: { id: string; email: string | null; name: string | null; avatarUrl: string | null; planId: string }) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
    planId: user.planId,
  };
}
