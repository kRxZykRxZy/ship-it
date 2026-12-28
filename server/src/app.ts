/** Hono application: authenticated dashboard API, MCP and public app proxy. */
import { Hono } from 'hono';
import type { Config } from './config.js';
import type { Database } from './db/types.js';
import type { Providers } from './providers/registry.js';
import { AppEnv, identityMiddleware } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { meRoutes } from './routes/me.js';
import { connectionsRoutes } from './routes/connections.js';
import { projectsRoutes } from './routes/projects.js';
import { accountRoutes } from './routes/account.js';
import { billingRoutes } from './routes/billing.js';
import { keysRoutes } from './routes/keys.js';
import { runtimeRoutes } from './routes/runtime.js';
import { mcpRoutes } from './routes/mcp.js';
import { previewRoutes } from './routes/preview.js';
import { downloadRoutes } from './routes/download.js';
import { publicPlan, PLANS } from '@shipit/shared';

export interface AppDeps { config:Config; db:Database; providers:Providers; }
export type FrontendHandler=(req:Request)=>Promise<Response>;

export function createApp(deps:AppDeps,frontend:FrontendHandler):Hono<AppEnv>{
  const app=new Hono<AppEnv>();
  app.use('*',async(c,next)=>{c.set('config',deps.config);c.set('db',deps.db);c.set('providers',deps.providers);await next();});
  app.use('*',identityMiddleware);
  app.get('/api/plans',c=>c.json({plans:Object.values(PLANS).map(publicPlan),tokensPerCredit:20_000}));
  app.route('/api/auth',authRoutes);
  app.route('/api',meRoutes);
  app.route('/api/connections',connectionsRoutes);
  app.route('/api/projects',projectsRoutes);
  app.route('/api/projects',runtimeRoutes);
  app.route('/api/account',accountRoutes);
  app.route('/api/keys',keysRoutes);
  app.route('/api/billing',billingRoutes);
  app.route('/api/zip',downloadRoutes);
  app.route('/app',previewRoutes);
  app.route('/mcp',mcpRoutes);
  app.get('/api/usage',async c=>{
    const user=c.get('user');if(!user)return c.json({error:{code:'UNAUTHORIZED',message:'Sign in required'}},401);
    return c.json(await deps.providers.runtime.getUsage(user.id));
  });
  app.get('/api/health',c=>c.json({ok:true,app:deps.config.appName}));
  app.notFound(async c=>{
    if(c.req.path.startsWith('/api/')||c.req.path==='/mcp'||c.req.path.startsWith('/mcp/')||c.req.path==='/app'||c.req.path.startsWith('/app/')){
      return c.json({error:{code:'NOT_FOUND',message:'Unknown API route.'}},404);
    }
    return frontend(c.req.raw);
  });
  return app;
}
