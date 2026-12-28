/** Account lifecycle: delete our data, never the user's repos/sites/DB. */

import { Hono } from 'hono';
import { AppEnv, clearSessionCookie, csrfMiddleware, requireUser } from '../middleware/auth.js';

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.use('*', csrfMiddleware, requireUser);

accountRoutes.delete('/', async (c) => {
  const user = c.get('user')!;
  const providers = c.get('providers');

  // Revoke third-party tokens at the provider. Real providers gain a revoke()
  // step in their phases; mock revoke is a no-op. Deleting our copy always runs.
  await revokeAll(providers, user.id);

  await providers.db.deleteUserData(user.id);
  clearSessionCookie(c);
  return c.json({ ok: true });
});

async function revokeAll(providers: import('../providers/registry.js').Providers, userId: string): Promise<void> {
  const conns = await providers.db.listConnections(userId);
  await Promise.allSettled(
    conns.map(async (c) => {
      // Add provider-specific revocation here as integrations land.
      void c.type;
    }),
  );
}