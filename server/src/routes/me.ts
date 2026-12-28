/** GET /api/me and public runtime config for the browser. */

import { Hono } from 'hono';
import { AppEnv, apiError, requireUser, sendError } from '../middleware/auth.js';
import { publicUser } from './auth.js';
import { ConnectionDTO, CONN_TYPES, ConnectionType } from '@shipit/shared';
import { buildConnectionsChecklist } from '../services/connections.js';

export const meRoutes = new Hono<AppEnv>();

/** Only VITE-prefixed config reaches the browser. Never expose tokens or keys. */
meRoutes.get('/config', async (c) => {
  const cfg = c.get('config');
  return c.json({
    appName: cfg.vite.appName,
    previewOrigin: cfg.vite.previewOrigin,
    supabaseUrl: cfg.vite.supabaseUrl,
    supabasePublishableKey: cfg.vite.supabasePublishableKey,
    authProvider: cfg.vite.authProvider,
    platformAiEnabled: cfg.vite.platformAiEnabled,
  });
});

meRoutes.get('/me', requireUser, async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const month = new Date().toISOString().slice(0, 7);
  const usage = await db.getUsage(user.id, month);
  const subscription = await db.getSubscription(user.id);
  return c.json({
    user: publicUser(user),
    connections: await buildConnectionsChecklist(c.get('providers'), user.id),
    usage: { month, creditsUsed: usage.creditsUsed, platformTokens: usage.platformTokens },
    subscription: subscription
      ? { planId: subscription.planId, status: subscription.status, membershipId: subscription.membershipId }
      : null,
    allowedConnectionTypes: CONN_TYPES,
  });
});