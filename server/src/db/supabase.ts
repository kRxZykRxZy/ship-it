/** Production PostgreSQL driver. All writes use the service-role key on the server only. */
import { randomUUID } from 'node:crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';
import type {
  Database, User, ConnectionRow, InsertConnection, ProjectRow, UsageRow,
  SubscriptionRow, WebhookEventRow
} from './types.js';

type Row=Record<string,unknown>;
function fail(error:{message:string}|null):void{if(error)throw new Error('Supabase database: '+error.message);}
function str(v:unknown):string{return String(v??'');}
function nullable(v:unknown):string|null{return (v as string|null|undefined)??null;}
function userMap(r:Row):User{return {id:str(r.id),email:nullable(r.email),name:nullable(r.name),avatarUrl:nullable(r.avatar_url),authProvider:str(r.auth_provider),providerUserId:str(r.provider_user_id),planId:str(r.plan_id||'free'),createdAt:str(r.created_at),updatedAt:str(r.updated_at)};}
function connectionMap(r:Row):ConnectionRow{return {id:str(r.id),userId:str(r.user_id),type:str(r.type),status:str(r.status),label:nullable(r.label),detail:nullable(r.detail),encryptedToken:nullable(r.encrypted_token),configJson:typeof r.config_json==='string'?r.config_json:r.config_json?JSON.stringify(r.config_json):null,createdAt:str(r.created_at),updatedAt:str(r.updated_at)};}
function projectMap(r:Row):ProjectRow{return {id:str(r.id),userId:str(r.user_id),name:str(r.name),description:nullable(r.description),stack:str(r.stack),repoOwner:nullable(r.repo_owner),repoName:nullable(r.repo_name),status:str(r.status),createdAt:str(r.created_at),updatedAt:str(r.updated_at)};}
function usageMap(r:Row):UsageRow{return {id:str(r.id),userId:str(r.user_id),month:str(r.month),creditsUsed:Number(r.credits_used??0),platformTokens:Number(r.platform_tokens??0),updatedAt:str(r.updated_at)};}
function subMap(r:Row):SubscriptionRow{return {id:str(r.id),userId:str(r.user_id),membershipId:nullable(r.membership_id),planId:str(r.plan_id),status:str(r.status),currentPeriodEnd:nullable(r.current_period_end),createdAt:str(r.created_at),updatedAt:str(r.updated_at)};}
function webhookMap(r:Row):WebhookEventRow{return {id:str(r.id),provider:str(r.provider),eventId:str(r.event_id),eventType:str(r.event_type),handled:Boolean(r.handled),rawJson:str(r.raw_json),createdAt:str(r.created_at)};}
const isoNow=()=>new Date().toISOString();

export class SupabaseDatabase implements Database {
  readonly kind='supabase' as const;
  private client:SupabaseClient;
  constructor(config:Config){
    if(!config.supabaseUrl||!config.supabaseSecretKey)throw new Error('Supabase DB requires SUPABASE_URL and SUPABASE_SECRET_KEY');
    this.client=createClient(config.supabaseUrl,config.supabaseSecretKey,{auth:{autoRefreshToken:false,persistSession:false}});
  }
  async findUserByProvider(provider:string,providerUserId:string){const {data,error}=await this.client.from('users').select('*').eq('auth_provider',provider).eq('provider_user_id',providerUserId).maybeSingle();fail(error);return data?userMap(data as Row):null;}
  async findUserById(id:string){const {data,error}=await this.client.from('users').select('*').eq('id',id).maybeSingle();fail(error);return data?userMap(data as Row):null;}
  async createUser(d:{id:string;email:string|null;name:string|null;avatarUrl:string|null;authProvider:string;providerUserId:string}){
    const ts=isoNow();const {data,error}=await this.client.from('users').insert({id:d.id,email:d.email,name:d.name,avatar_url:d.avatarUrl,auth_provider:d.authProvider,provider_user_id:d.providerUserId,plan_id:'free',created_at:ts,updated_at:ts}).select('*').single();fail(error);return userMap(data as Row);
  }
  async updateUserPlan(userId:string,planId:string){const {error}=await this.client.from('users').update({plan_id:planId,updated_at:isoNow()}).eq('id',userId);fail(error);}
  async findConnection(userId:string,type:string){const {data,error}=await this.client.from('connections').select('*').eq('user_id',userId).eq('type',type).maybeSingle();fail(error);return data?connectionMap(data as Row):null;}
  async upsertConnection(i:InsertConnection){
    const row={id:randomUUID(),user_id:i.userId,type:i.type,status:i.status,label:i.label??null,detail:i.detail??null,encrypted_token:i.encryptedToken??null,config_json:i.config??null,created_at:isoNow(),updated_at:isoNow()};
    const {error}=await this.client.from('connections').upsert(row,{onConflict:'user_id,type'});fail(error);
  }
  async setConnectionStatus(u:string,t:string,s:string,d?:string|null){const {error}=await this.client.from('connections').update({status:s,detail:d??null,updated_at:isoNow()}).eq('user_id',u).eq('type',t);fail(error);}
  async clearConnection(u:string,t:string){const {error}=await this.client.from('connections').delete().eq('user_id',u).eq('type',t);fail(error);}
  async listConnections(u:string){const {data,error}=await this.client.from('connections').select('*').eq('user_id',u).order('type');fail(error);return (data??[]).map(x=>connectionMap(x as Row));}
  async listProjects(u:string){const {data,error}=await this.client.from('projects').select('*').eq('user_id',u).order('updated_at',{ascending:false});fail(error);return (data??[]).map(x=>projectMap(x as Row));}
  async createProject(d:{id:string;userId:string;name:string;description:string|null;stack:string}){
    const ts=isoNow();const {data,error}=await this.client.from('projects').insert({id:d.id,user_id:d.userId,name:d.name,description:d.description,stack:d.stack,status:'created',created_at:ts,updated_at:ts}).select('*').single();fail(error);return projectMap(data as Row);
  }
  async findProjectById(id:string){const {data,error}=await this.client.from('projects').select('*').eq('id',id).maybeSingle();fail(error);return data?projectMap(data as Row):null;}
  async updateProject(id:string,p:Partial<Pick<ProjectRow,'name'|'description'|'status'|'repoOwner'|'repoName'>>){
    const v:Record<string,unknown>={updated_at:isoNow()};
    if(p.name!==undefined)v.name=p.name;if(p.description!==undefined)v.description=p.description;
    if(p.status!==undefined)v.status=p.status;if(p.repoOwner!==undefined)v.repo_owner=p.repoOwner;
    if(p.repoName!==undefined)v.repo_name=p.repoName;
    const {error}=await this.client.from('projects').update(v).eq('id',id);fail(error);
  }
  async countProjects(u:string){const {count,error}=await this.client.from('projects').select('id',{count:'exact',head:true}).eq('user_id',u);fail(error);return Number(count??0);}
  async getUsage(u:string,m:string){
    let {data,error}=await this.client.from('usage').select('*').eq('user_id',u).eq('month',m).maybeSingle();fail(error);
    if(!data){const ts=isoNow();const inserted=await this.client.from('usage').upsert({id:randomUUID(),user_id:u,month:m,credits_used:0,platform_tokens:0,updated_at:ts},{onConflict:'user_id,month',ignoreDuplicates:true});fail(inserted.error);const found=await this.client.from('usage').select('*').eq('user_id',u).eq('month',m).single();fail(found.error);data=found.data;}
    return usageMap(data as Row);
  }
  async addCreditsUsed(u:string,m:string,credits:number,tokens:number){
    const {error}=await this.client.rpc('shipit_add_usage',{p_user_id:u,p_month:m,p_credits:credits,p_tokens:tokens});fail(error);
    return this.getUsage(u,m);
  }
  async upsertSubscription(d:{userId:string;membershipId:string|null;planId:string;status:string;currentPeriodEnd:string|null}){
    const ts=isoNow();const {error}=await this.client.from('subscriptions').upsert({id:randomUUID(),user_id:d.userId,membership_id:d.membershipId,plan_id:d.planId,status:d.status,current_period_end:d.currentPeriodEnd,created_at:ts,updated_at:ts},{onConflict:'user_id'});fail(error);
  }
  async getSubscription(u:string){const {data,error}=await this.client.from('subscriptions').select('*').eq('user_id',u).maybeSingle();fail(error);return data?subMap(data as Row):null;}
  async findWebhookEvent(p:string,id:string){const {data,error}=await this.client.from('webhook_events').select('*').eq('provider',p).eq('event_id',id).maybeSingle();fail(error);return data?webhookMap(data as Row):null;}
  async insertWebhookEvent(d:{provider:string;eventId:string;eventType:string;handled:boolean;raw:string}){
    const {error}=await this.client.from('webhook_events').insert({id:randomUUID(),provider:d.provider,event_id:d.eventId,event_type:d.eventType,handled:d.handled,raw_json:d.raw,created_at:isoNow()});fail(error);
  }
  async deleteUserData(u:string){const {error}=await this.client.from('users').delete().eq('id',u);fail(error);}
  async close(){/* Supabase client has no explicit close method. */}
}
