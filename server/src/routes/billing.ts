/** Whop checkout, customer self-service and signed membership webhook handling. */
import { Hono } from 'hono';
import { z } from 'zod';
import { AppEnv, csrfMiddleware, requireUser, apiError, sendError } from '../middleware/auth.js';
import { MockBillingProvider } from '../providers/billing.js';
import { isPlanId } from '@shipit/shared';

export const billingRoutes=new Hono<AppEnv>();
const html=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

async function processMembershipWebhook(c:any,raw:string,headers:Record<string,string|undefined>){
  const providers=c.get('providers');
  const billing=providers.billing;
  const parsed=await billing.verifyAndParse(raw,headers);
  if(!parsed.eventId)throw new Error('Webhook event ID is missing');
  const db=providers.db;
  if(await db.findWebhookEvent('whop',parsed.eventId))return {duplicate:true};
  const member=parsed.membership;
  if(member){
    if(!member.id||!member.userId)throw new Error('Verified membership event lacks Ship It checkout metadata (shipit_user_id)');
    const user=await db.findUserById(member.userId);
    if(!user)throw new Error('Membership metadata refers to an unknown Ship It user');
    const planId=isPlanId(member.planId)&&member.planId!=='free'?member.planId:'free';
    const access=billing.accessFromStatus(member.status,member.currentPeriodEnd);
    await db.upsertSubscription({
      userId:user.id,membershipId:member.id,planId,
      status:member.status||'inactive',currentPeriodEnd:member.currentPeriodEnd??null
    });
    await db.updateUserPlan(user.id,access==='granted'?planId:'free');
  }
  await db.insertWebhookEvent({provider:'whop',eventId:parsed.eventId,eventType:parsed.type,handled:true,raw});
  return {duplicate:false,type:parsed.type};
}

billingRoutes.post('/checkout',csrfMiddleware,requireUser,async c=>{
  const body=await c.req.json().catch(()=>null);
  const parsed=z.object({planId:z.enum(['pro','studio'])}).safeParse(body);
  if(!parsed.success)return sendError(c,400,apiError('VALIDATION','Choose a valid paid plan.'));
  try{
    const checkout=await c.get('providers').billing.createCheckout(c.get('user')!.id,parsed.data.planId);
    return c.json({purchaseUrl:checkout.purchaseUrl,mode:c.get('providers').billing.mode});
  }catch(e){return sendError(c,502,apiError('UPSTREAM',e instanceof Error?e.message:'Could not create checkout'));}
});

billingRoutes.get('/manage',requireUser,async c=>{
  const sub=await c.get('db').getSubscription(c.get('user')!.id);
  if(!sub?.membershipId)return sendError(c,404,apiError('NOT_FOUND','No Whop membership is linked to this account.'));
  try{
    const url=await c.get('providers').billing.getManageUrl(sub.membershipId);
    return c.json({url});
  }catch(e){return sendError(c,502,apiError('UPSTREAM',e instanceof Error?e.message:'Could not retrieve membership'));}
});

billingRoutes.post('/cancel',csrfMiddleware,requireUser,async c=>{
  const body=await c.req.json().catch(()=>({}));
  const parsed=z.object({cancelAtPeriodEnd:z.boolean().default(true)}).safeParse(body);
  if(!parsed.success)return sendError(c,400,apiError('VALIDATION','Invalid cancellation request.'));
  const user=c.get('user')!;
  const db=c.get('db');
  const sub=await db.getSubscription(user.id);
  if(!sub?.membershipId)return sendError(c,404,apiError('NOT_FOUND','No active membership found.'));
  try{
    await c.get('providers').billing.cancel(sub.membershipId,parsed.data.cancelAtPeriodEnd);
    if(!parsed.data.cancelAtPeriodEnd){
      await db.updateUserPlan(user.id,'free');
      await db.upsertSubscription({userId:user.id,membershipId:sub.membershipId,planId:sub.planId,status:'canceled',currentPeriodEnd:sub.currentPeriodEnd});
    }
    return c.json({ok:true,cancelAtPeriodEnd:parsed.data.cancelAtPeriodEnd});
  }catch(e){return sendError(c,502,apiError('UPSTREAM',e instanceof Error?e.message:'Could not cancel membership'));}
});

/** Public endpoint: Whop sends raw signed bodies. Never trust redirect parameters. */
billingRoutes.post('/webhook',async c=>{
  const raw=await c.req.text();
  try{
    const headers:Record<string,string|undefined>={};
    for(const key of ['webhook-id','webhook-timestamp','webhook-signature','x-whop-webhook-id','x-whop-signature','x-whop-event-type']){
      headers[key]=c.req.header(key);
    }
    const result=await processMembershipWebhook(c,raw,headers);
    return c.json({received:true,...result});
  }catch(e){
    const message=e instanceof Error?e.message:'Webhook rejected';
    const status=/signature|timestamp|replay/i.test(message)?401:400;
    return c.json({error:message},status);
  }
});

/** Local-only mock checkout. It is unavailable in production and never calls Whop. */
billingRoutes.get('/mock-checkout',c=>{
  const cfg=c.get('config');
  const billing=c.get('providers').billing;
  if(cfg.nodeEnv==='production'||!(billing instanceof MockBillingProvider))return c.text('Not found',404);
  const userId=c.req.query('userId')??'';
  const membershipId=c.req.query('membershipId')??'';
  const planId=c.req.query('planId')??'free';
  if(!userId||!membershipId||!isPlanId(planId))return c.text('Invalid mock checkout',400);
  const u=html(userId),m=html(membershipId),p=html(planId);
  return c.html('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ship It mock checkout</title><style>body{font:16px system-ui;background:#0b1020;color:#edf2ff;display:grid;place-items:center;min-height:100vh;margin:0}.card{padding:32px;max-width:480px;border:1px solid #334155;border-radius:18px;background:#111a2e}button{padding:12px 18px;border:0;border-radius:9px;background:#6366f1;color:white;font-weight:600;cursor:pointer}</style></head><body><main class="card"><h1>Development checkout</h1><p>This is a local simulation. It does not take a payment.</p><p>Plan: '+p+'</p><button id="pay">Simulate successful membership</button><p id="status"></p></main><script>document.getElementById("pay").onclick=async()=>{const r=await fetch("/api/billing/mock-complete",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({userId:"'+u+'",membershipId:"'+m+'",planId:"'+p+'"})});document.getElementById("status").textContent=r.ok?"Plan activated. You can close this tab.":await r.text();};</script></body></html>');
});
billingRoutes.post('/mock-complete',csrfMiddleware,async c=>{
  const cfg=c.get('config');
  const billing=c.get('providers').billing;
  if(cfg.nodeEnv==='production'||!(billing instanceof MockBillingProvider))return c.text('Not found',404);
  const body=await c.req.json().catch(()=>null);
  const parsed=z.object({userId:z.string().min(1),membershipId:z.string().min(1),planId:z.enum(['pro','studio'])}).safeParse(body);
  if(!parsed.success)return c.json({error:'Invalid mock membership'},400);
  const {body:raw,signature,eventId}=billing.encodeEvent('membership.activated',{id:parsed.data.membershipId,planId:parsed.data.planId,status:'active',userId:parsed.data.userId});
  try{
    await processMembershipWebhook(c,raw,{'x-whop-webhook-id':eventId,'x-whop-signature':signature,'x-whop-event-type':'membership.activated'});
    return c.json({ok:true});
  }catch(e){return c.json({error:e instanceof Error?e.message:'Could not activate plan'},400);}
});
