/** Authenticated application runtime and build controls. */
import { Hono } from 'hono';
import { z } from 'zod';
import { AppEnv, apiError, csrfMiddleware, requireUser, sendError } from '../middleware/auth.js';

export const runtimeRoutes=new Hono<AppEnv>();
runtimeRoutes.use('*',csrfMiddleware,requireUser);
function failure(c:any,e:unknown){
  const message=e instanceof Error?e.message:'Runtime operation failed';
  const status=/not found/i.test(message)?404:/limit|allowance|plan/i.test(message)?403:/busy|all global/i.test(message)?429:503;
  return sendError(c,status,apiError(status===404?'NOT_FOUND':status===403?'PLAN_LIMIT':status===429?'RATE_LIMITED':'UPSTREAM',message));
}
runtimeRoutes.get('/:id/runtime',async c=>{
  try{return c.json(await c.get('providers').runtime.getAppStatus(c.get('user')!.id,c.req.param('id')));}
  catch(e){return failure(c,e);}
});
runtimeRoutes.post('/:id/runtime/start',async c=>{
  try{return c.json(await c.get('providers').runtime.startApp(c.get('user')!.id,c.req.param('id')));}
  catch(e){return failure(c,e);}
});
runtimeRoutes.post('/:id/runtime/stop',async c=>{
  try{await c.get('providers').runtime.stopApp(c.get('user')!.id,c.req.param('id'));return c.json({ok:true,status:'stopped'});}
  catch(e){return failure(c,e);}
});
runtimeRoutes.post('/:id/runtime/restart',async c=>{
  try{const manager=c.get('providers').runtime;await manager.stopApp(c.get('user')!.id,c.req.param('id'));return c.json(await manager.startApp(c.get('user')!.id,c.req.param('id')));}
  catch(e){return failure(c,e);}
});
runtimeRoutes.get('/:id/logs',async c=>{
  try{return c.json({logs:await c.get('providers').runtime.getAppLogs(c.get('user')!.id,c.req.param('id'))});}
  catch(e){return failure(c,e);}
});
runtimeRoutes.put('/:id/files',async c=>{
  const body=await c.req.json().catch(()=>null);
  const parsed=z.object({files:z.array(z.object({path:z.string().min(1).max(240),content:z.string()})).min(1).max(100)}).safeParse(body);
  if(!parsed.success)return sendError(c,400,apiError('VALIDATION','Provide 1–100 text files.'));
  try{await c.get('providers').runtime.saveProjectFiles(c.get('user')!.id,c.req.param('id'),parsed.data.files);return c.json({ok:true,files:parsed.data.files.length});}
  catch(e){return failure(c,e);}
});
runtimeRoutes.post('/:id/builds',async c=>{
  try{const job=await c.get('providers').runtime.buildApp(c.get('user')!.id,c.req.param('id'));return c.json({job},202);}
  catch(e){return failure(c,e);}
});
runtimeRoutes.get('/:id/builds/:jobId',async c=>{
  try{return c.json({job:await c.get('providers').runtime.getBuildStatus(c.get('user')!.id,c.req.param('jobId'))});}
  catch(e){return failure(c,e);}
});
