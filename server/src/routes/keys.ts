/** Per-user MCP API keys. The plaintext secret is returned exactly once. */
import { Hono } from 'hono';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { AppEnv, apiError, csrfMiddleware, requireUser, sendError } from '../middleware/auth.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export const keysRoutes=new Hono<AppEnv>();
keysRoutes.use('*',csrfMiddleware,requireUser);

keysRoutes.get('/',async c=>{
  const rows=await c.get('providers').platformStore.listApiKeys(c.get('user')!.id);
  return c.json({keys:rows.map(k=>({id:k.id,name:k.name,prefix:k.prefix,lastUsedAt:k.lastUsedAt,createdAt:k.createdAt,revokedAt:k.revokedAt}))});
});
keysRoutes.post('/',async c=>{
  const body=await c.req.json().catch(()=>null);
  const parsed=z.object({name:z.string().trim().min(1).max(60)}).safeParse(body);
  if(!parsed.success)return sendError(c,400,apiError('VALIDATION','Key name must be 1–60 characters.'));
  const user=c.get('user')!;
  const raw='shipit_'+randomToken(32);
  const row={id:randomUUID(),userId:user.id,name:parsed.data.name,prefix:raw.slice(0,18),keyHash:sha256(raw),lastUsedAt:null,createdAt:new Date().toISOString(),revokedAt:null};
  await c.get('providers').platformStore.createApiKey(row);
  return c.json({key:{id:row.id,name:row.name,prefix:row.prefix,createdAt:row.createdAt},apiKey:raw},201);
});
keysRoutes.delete('/:id',async c=>{
  await c.get('providers').platformStore.revokeApiKey(c.get('user')!.id,c.req.param('id'));
  return c.json({ok:true});
});
