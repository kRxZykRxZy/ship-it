import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import type { Config, BillingMode } from '../config.js';

export type MembershipAccess='granted'|'denied';
export interface MembershipInput { id:string; planId:string; status:string; userId?:string|null; currentPeriodEnd?:string|null; }
export interface ParsedWebhook { eventId:string; type:string; membership:MembershipInput|null; duplicate:boolean; }
export interface CheckoutResult { purchaseUrl:string; membershipId:string|null; }
export interface BillingProvider {
  readonly mode:BillingMode;
  createCheckout(userId:string,planId:string):Promise<CheckoutResult>;
  cancel(membershipId:string,cancelAtPeriodEnd:boolean):Promise<void>;
  getManageUrl(membershipId:string):Promise<string|null>;
  verifyAndParse(rawBody:string,headers:Record<string,string|undefined>):Promise<ParsedWebhook>;
  accessFromStatus(status:string,currentPeriodEnd?:string|null):MembershipAccess;
}
export function memberAccess(status:string,now=Date.now(),periodEnd?:string|null):MembershipAccess {
  if(status==='active'||status==='trialing')return periodEnd&&Date.parse(periodEnd)<now?'denied':'granted';
  if(status==='past_due')return periodEnd&&Date.parse(periodEnd)+3*86_400_000<now?'denied':'granted';
  return 'denied';
}
const MOCK_SECRET='mock-whop-secret';
const hmac=(secret:string,value:string)=>createHmac('sha256',secret).update(value).digest();
function safeEqual(a:Buffer,b:Buffer){return a.length===b.length&&timingSafeEqual(a,b);}

export class MockBillingProvider implements BillingProvider {
  readonly mode:BillingMode='mock';
  async createCheckout(userId:string,planId:string):Promise<CheckoutResult>{
    const membershipId='mock-membership-'+randomUUID();
    const q=new URLSearchParams({membershipId,planId,userId});
    return {purchaseUrl:'/api/billing/mock-checkout?'+q.toString(),membershipId};
  }
  async cancel(){}
  async getManageUrl(id:string){return '/api/billing/mock-checkout?membershipId='+encodeURIComponent(id)+'&manage=1';}
  encodeEvent(type:string,m:{id:string;planId:string;status:string;userId:string;currentPeriodEnd?:string}){
    const body=JSON.stringify({type,data:{id:m.id,plan_id:m.planId,status:m.status,user_id:m.userId,current_period_end:m.currentPeriodEnd??null}});
    return {body,signature:hmac(MOCK_SECRET,body).toString('hex'),eventId:'mock-whop-'+m.id+'-'+type};
  }
  async verifyAndParse(body:string,headers:Record<string,string|undefined>):Promise<ParsedWebhook>{
    const signature=headers['x-whop-signature'];
    if(!signature||!safeEqual(Buffer.from(signature),hmac(MOCK_SECRET,body).toString('hex')?Buffer.from(hmac(MOCK_SECRET,body).toString('hex')):Buffer.alloc(0)))throw new Error('Invalid mock webhook signature');
    const payload=JSON.parse(body) as {type?:string;data?:Record<string,unknown>};
    const d=payload.data??{};
    return {eventId:headers['x-whop-webhook-id']??'',type:headers['x-whop-event-type']??payload.type??'membership.updated',duplicate:false,membership:{
      id:String(d.id??''),planId:String(d.plan_id??'free'),status:String(d.status??'inactive'),
      userId:typeof d.user_id==='string'?d.user_id:null,
      currentPeriodEnd:typeof d.current_period_end==='string'?d.current_period_end:null
    }};
  }
  accessFromStatus(s:string,p?:string|null){return memberAccess(s,Date.now(),p);}
}
class WhopBillingProvider implements BillingProvider {
  readonly mode:BillingMode='whop';
  constructor(private config:Config){}
  private async request<T>(path:string,init:RequestInit={}):Promise<T>{
    if(!this.config.whopApiKey)throw new Error('WHOP_API_KEY is not configured');
    const base=this.config.whopApiBase.replace(/\/+$/,'');
    const url=base+'/'+path.replace(/^\/+/,'');
    const response=await fetch(url,{...init,headers:{
      Authorization:'Bearer '+this.config.whopApiKey,
      'Api-Version-Date':this.config.whopApiVersionDate,
      Accept:'application/json',
      ...(init.body?{'Content-Type':'application/json'}:{}),...init.headers
    },signal:AbortSignal.timeout(20_000)});
    const body=await response.text();let data:Record<string,unknown>={};
    try{data=body?JSON.parse(body) as Record<string,unknown>:{};}catch{}
    if(!response.ok)throw new Error('Whop API '+response.status+': '+(typeof data.message==='string'?data.message:body.slice(0,1000)));
    return data as T;
  }
  async createCheckout(userId:string,planId:string):Promise<CheckoutResult>{
    const variantId=planId==='pro'?this.config.whopVariantPro:planId==='studio'?this.config.whopVariantStudio:null;
    if(!variantId)throw new Error('No Whop variant configured for '+planId);
    const r=await this.request<{purchase_url?:string}>('/checkout_configurations',{
      method:'POST',headers:{'Idempotency-Key':randomUUID()},
      body:JSON.stringify({account_id:this.config.whopAccountId,variant_id:variantId,
        metadata:{shipit_user_id:userId,shipit_plan_id:planId},
        redirect_url:this.config.appUrl.replace(/\/+$/,'')+'/settings?billing=complete'})
    });
    if(!r.purchase_url)throw new Error('Whop did not return a checkout purchase_url');
    return {purchaseUrl:r.purchase_url,membershipId:null};
  }
  async cancel(id:string,cancelAtPeriodEnd:boolean){
    const path='/memberships/'+encodeURIComponent(id);
    if(cancelAtPeriodEnd)await this.request(path,{method:'PATCH',headers:{'Idempotency-Key':randomUUID()},body:JSON.stringify({cancel_at_period_end:true})});
    else await this.request(path+'/cancel',{method:'POST',headers:{'Idempotency-Key':randomUUID()},body:JSON.stringify({send_email:true})});
  }
  async getManageUrl(id:string){const r=await this.request<{manage_url?:string|null}>('/memberships/'+encodeURIComponent(id));return r.manage_url??null;}
  async verifyAndParse(body:string,headers:Record<string,string|undefined>):Promise<ParsedWebhook>{
    const id=headers['webhook-id'],timestamp=headers['webhook-timestamp'],signature=headers['webhook-signature'];
    if(!id||!timestamp||!signature)throw new Error('Missing Whop webhook signature headers');
    const seconds=Number(timestamp);
    if(!Number.isFinite(seconds)||Math.abs(Date.now()/1000-seconds)>300)throw new Error('Whop webhook timestamp outside 5-minute replay window');
    const expected=hmac(this.config.whopWebhookSecret!,id+'.'+timestamp+'.'+body);
    const signatures=signature.split(/\s+/).flatMap(s=>{const [v,b64]=s.split(',',2);return v==='v1'&&b64?[Buffer.from(b64,'base64')]:[];});
    if(!signatures.some(sig=>safeEqual(sig,expected)))throw new Error('Invalid Whop webhook signature');
    const payload=JSON.parse(body) as {type?:string;data?:Record<string,unknown>};
    const d=payload.data??{};
    const type=String(payload.type??'');
    if(!type.startsWith('membership.'))return {eventId:id,type,membership:null,duplicate:false};
    const meta=(d.metadata??{}) as Record<string,unknown>;
    const variant=String(d.variant_id??'');
    const planId=String(meta.shipit_plan_id??(variant===this.config.whopVariantPro?'pro':variant===this.config.whopVariantStudio?'studio':'free'));
    return {eventId:id,type,membership:{
      id:String(d.id??''),planId,status:String(d.status??''),
      userId:typeof meta.shipit_user_id==='string'?meta.shipit_user_id:null,
      currentPeriodEnd:typeof d.current_period_end==='string'?d.current_period_end:typeof d.expires_at==='string'?d.expires_at:null
    },duplicate:false};
  }
  accessFromStatus(s:string,p?:string|null){return memberAccess(s,Date.now(),p);}
}
export function createBillingProvider(config:Config):BillingProvider {
  return config.billingProvider==='mock'?new MockBillingProvider():new WhopBillingProvider(config);
}
