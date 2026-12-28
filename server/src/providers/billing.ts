/**
 * Whop billing adapter. Development API base is Whop Sandbox; production is
 * Whop Live (enforced by config validation). Access is only granted from a
 * cryptographically verified membership webhook, never a checkout redirect.
 */
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import type { BillingMode, Config } from '../config.js';

export type MembershipAccess='granted'|'denied';
export interface MembershipInput {
  id:string; planId:string; status:string; userId?:string|null;
  currentPeriodEnd?:string|null;
}
export interface ParsedWebhook {
  eventId:string; type:string; membership:MembershipInput|null; duplicate:boolean;
}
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
  switch(status){
    case 'trialing':
    case 'active':
      return periodEnd&&Date.parse(periodEnd)<now?'denied':'granted';
    case 'past_due':
      return periodEnd&&Date.parse(periodEnd)+3*86_400_000<now?'denied':'granted';
    default:return 'denied';
  }
}
const MOCK_WEBHOOK_SECRET='mock-whop-secret';
function mockSign(body:string){return createHmac('sha256',MOCK_WEBHOOK_SECRET).update(body).digest('hex');}
function timingSafeString(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
class MockBillingProvider implements BillingProvider {
  readonly mode:BillingMode='mock';
  async createCheckout(userId:string,planId:string):Promise<CheckoutResult>{
    const membershipId='mock-membership-'+randomUUID();
    const q=new URLSearchParams({membershipId,planId,userId});
    return {purchaseUrl:'/api/billing/mock-checkout?'+q.toString(),membershipId};
  }
  async cancel(){}
  async getManageUrl(id:string){return '/api/billing/mock-checkout?membershipId='+encodeURIComponent(id)+'&manage=1';}
  encodeEvent(type:string,membership:{id:string;planId:string;status:string;userId:string;currentPeriodEnd?:string}){
    const body=JSON.stringify({type,data:{id:membership.id,plan_id:membership.planId,status:membership.status,user_id:membership.userId,current_period_end:membership.currentPeriodEnd??null}});
    return {body,signature:mockSign(body),eventId:'mock-whop-'+membership.id+'-'+type};
  }
  async verifyAndParse(rawBody:string,headers:Record<string,string|undefined>):Promise<ParsedWebhook>{
    const signature=headers['x-whop-signature'];
    if(!signature||!timingSafeString(mockSign(rawBody),signature))throw new Error('Invalid mock webhook signature');
    let payload:Record<string,unknown>;
    try{payload=JSON.parse(rawBody) as Record<string,unknown>;}catch{throw new Error('Invalid webhook JSON');}
    const data=(payload.data??{}) as Record<string,unknown>;
    return {eventId:headers['x-whop-webhook-id']??String(payload.id??''),type:headers['x-whop-event-type']??String(payload.type??'membership.updated'),duplicate:false,membership:{
      id:String(data.id??''),planId:String(data.plan_id??'free'),status:String(data.status??'active'),
      userId:typeof data.user_id==='string'?data.user_id:null,
      currentPeriodEnd:typeof data.current_period_end==='string'?data.current_period_end:null
    }};
  }
  accessFromStatus(status:string,periodEnd?:string|null){return memberAccess(status,Date.now(),periodEnd);}
}

class WhopBillingProvider implements BillingProvider {
  readonly mode:BillingMode='whop';
  constructor(private config:Config){}
  private async request<T>(path:string,init:RequestInit={}):Promise<T>{
    if(!this.config.whopApiKey)throw new Error('WHOP_API_KEY is not configured');
    const response=await fetch(new URL(path,this.config.whopApiBase),{
      ...init,
      headers:{
        Authorization:'Bearer '+this.config.whopApiKey,
        'Api-Version-Date':this.config.whopApiVersionDate,
        Accept:'application/json',
        ...(init.body?{'Content-Type':'application/json'}:{}),
        ...init.headers
      },
      signal:AbortSignal.timeout(15_000)
    });
    const raw=await response.text();
    let data:Record<string,unknown>={};
    try{data=raw?JSON.parse(raw) as Record<string,unknown>:{};}catch{/* Keep response body for diagnostics. */}
    if(!response.ok)throw new Error('Whop API '+response.status+': '+(typeof data.message==='string'?data.message:raw.slice(0,1000)));
    return data as T;
  }
  async createCheckout(userId:string,planId:string):Promise<CheckoutResult>{
    const variantId=planId==='pro'?this.config.whopVariantPro:planId==='studio'?this.config.whopVariantStudio:null;
    if(!variantId)throw new Error('No Whop variant configured for plan '+planId);
    const result=await this.request<{purchase_url?:string;id?:string}>('/checkout_configurations',{
      method:'POST',
      headers:{'Idempotency-Key':randomUUID()},
      body:JSON.stringify({
        account_id:this.config.whopAccountId,
        variant_id:variantId,
        metadata:{shipit_user_id:userId,shipit_plan_id:planId},
        redirect_url:this.config.appUrl.replace(/\/+$/,'')+'/settings?billing=complete'
      })
    });
    if(!result.purchase_url)throw new Error('Whop did not return a checkout purchase_url');
    return {purchaseUrl:result.purchase_url,membershipId:null};
  }
  async cancel(membershipId:string,cancelAtPeriodEnd:boolean):Promise<void>{
    const id=encodeURIComponent(membershipId);
    if(cancelAtPeriodEnd){
      await this.request('/memberships/'+id,{method:'PATCH',headers:{'Idempotency-Key':randomUUID()},body:JSON.stringify({cancel_at_period_end:true})});
    }else{
      await this.request('/memberships/'+id+'/cancel',{method:'POST',headers:{'Idempotency-Key':randomUUID()},body:JSON.stringify({send_email:true})});
    }
  }
  async getManageUrl(membershipId:string):Promise<string|null>{
    const result=await this.request<{manage_url?:string|null}>('/memberships/'+encodeURIComponent(membershipId));
    return result.manage_url??null;
  }
  async verifyAndParse(rawBody:string,headers:Record<string,string|undefined>):Promise<ParsedWebhook>{
    const id=headers['webhook-id'];
    const timestamp=headers['webhook-timestamp'];
    const signature=headers['webhook-signature'];
    if(!id||!timestamp||!signature)throw new Error('Missing Whop webhook signature headers');
    const unix=Number(timestamp);
    if(!Number.isFinite(unix)||Math.abs(Date.now()/1000-unix)>300)throw new Error('Whop webhook timestamp is outside the 5-minute replay window');
    const signed=id+'.'+timestamp+'.'+rawBody;
    const expected=createHmac('sha256',this.config.whopWebhookSecret!).update(signed).digest();
    const candidates=signature.split(/\s+/).flatMap(part=>{
      const [version,value]=part.split(',',2);
      return version==='v1'&&value?[Buffer.from(value,'base64')]:[];
    });
    const valid=candidates.some(candidate=>candidate.length===expected.length&&timingSafeEqual(candidate,expected));
    if(!valid)throw new Error('Invalid Whop webhook signature');
    let payload:Record<string,unknown>;
    try{payload=JSON.parse(rawBody) as Record<string,unknown>;}catch{throw new Error('Invalid Whop webhook JSON');}
    const type=String(payload.type??'');
    const data=(payload.data??{}) as Record<string,unknown>;
    if(!type.startsWith('membership.'))return {eventId:id,type,membership:null,duplicate:false};
    const metadata=(data.metadata??{}) as Record<string,unknown>;
    const variantId=String(data.variant_id??'');
    const planId=String(metadata.shipit_plan_id??(
      variantId&&variantId===this.config.whopVariantPro?'pro':
      variantId&&variantId===this.config.whopVariantStudio?'studio':'free'
    ));
    const userId=typeof metadata.shipit_user_id==='string'?metadata.shipit_user_id:null;
    return {
      eventId:id,type,duplicate:false,
      membership:{
        id:String(data.id??''),planId,status:String(data.status??''),
        userId,
        currentPeriodEnd:typeof data.current_period_end==='string'?data.current_period_end:
          typeof data.expires_at==='string'?data.expires_at:null
      }
    };
  }
  accessFromStatus(status:string,periodEnd?:string|null){return memberAccess(status,Date.now(),periodEnd);}
}
export function createBillingProvider(config:Config):BillingProvider{
  if(config.billingProvider==='mock')return new MockBillingProvider();
  return new WhopBillingProvider(config);
}
export { MockBillingProvider };
