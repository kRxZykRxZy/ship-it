/** Assemble the Hono app: API, webhooks (later), SPA fallback at /, 404 for /api. */

import { Hono } from 'hono';
import { Config } from './config.js';
import { Database } from './db/types.js';
import { Providers } from './providers/registry.js';
import { AppEnv, identityMiddleware } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { connectionsRoutes } from './routes/connections.js';
import { projectsRoutes } from './routes/projects.js';
import { accountRoutes } from './routes/account.js';
import { downloadRoutes } from './routes/download.js';
import { publicPlan, PLANS } from '@shipit/shared';

export interface AppDeps {
  config: Config;
  db: Database;
  providers: Providers;
}

export type FrontendHandler = (req: Request) => Promise<Response>;

/** Create the full application with middleware + routes. */
export function createApp(deps: AppDeps, frontend: FrontendHandler): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  // Inject deps per request.
  app.use('*', async (c, next) => {
    c.set('config', deps.config);
    c.set('db', deps.db);
    c.set('providers', deps.providers);
    await next();
  });

  app.use('*', identityMiddleware);

  // Public pricing data is served from shared/plans (no secrets).
  app.get('/api/plans', (c) =>
    c.json({ plans: Object.values(PLANS).map(publicPlan), tokensPerCredit: 20_000 }),
  );

  app.route('/api/auth', authRoutes);
  app.route('/api', meRoutes);
  app.route('/api/connections', connectionsRoutes);
  app.route('/api/projects', projectsRoutes);
  app.route('/api/account', accountRoutes);
  app.route('/api/zip', downloadRoutes);

  app.get('/api/health', (c) => c.json({ ok: true, app: deps.config.appName }));

  // Unknown /api paths -> 404 JSON. Unknown non-API paths -> the SPA.
  app.notFound(async (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Unknown API route.' } }, 404);
    }
    return frontend(c.req.raw);
  });

  return app;
}