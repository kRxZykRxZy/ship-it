/**
 * Durable platform metadata. Development uses node:sqlite; production uses
 * the Ship It Supabase project. API keys are SHA-256 hashes only.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from '../db/sqlite-native.js';
import type { DatabaseSync as NativeDatabase } from 'node:sqlite';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Config } from '../config.js';

export interface ApiKeyRow { id:string; userId:string; name:string; prefix:string; keyHash:string; lastUsedAt:string|null; createdAt:string; revokedAt:string|null; }
export interface RuntimeAppRow {
  id:string; userId:string; projectId:string; slot:number|null; sandboxId:string|null;
  processId:string|null; port:number; publicTokenHash:string; publicTokenEncrypted:string;
  previewBaseUrl:string|null; previewTokenEncrypted:string|null; rootPath:string;
  status:'stopped'|'starting'|'running'|'error'; lastRequestAt:string|null;
  createdAt:string; updatedAt:string;
}
export interface RuntimeShardRow { slot:number; sandboxId:string; status:string; cpu:number; memoryGb:number; createdAt:string; updatedAt:string; lastActiveAt:string|null; }
export interface ProjectFile { path:string; content:string; }
export interface BuildJobRow {
  id:string; userId:string; projectId:string; status:string; logs:string; exitCode:number|null;
  billedSeconds:number; startedAt:string|null; finishedAt:string|null; createdAt:string; updatedAt:string;
}
export interface PlatformStore {
  createApiKey(row:ApiKeyRow):Promise<void>; listApiKeys(userId:string):Promise<ApiKeyRow[]>;
  findApiKeyByHash(hash:string):Promise<ApiKeyRow|null>; touchApiKey(id:string):Promise<void>;
  revokeApiKey(userId:string,id:string):Promise<void>;
  saveProjectFiles(projectId:string,files:ProjectFile[]):Promise<void>; listProjectFiles(projectId:string):Promise<ProjectFile[]>;
  getRuntimeAppByProject(userId:string,projectId:string):Promise<RuntimeAppRow|null>;
  getRuntimeAppByTokenHash(hash:string):Promise<RuntimeAppRow|null>;
  listRuntimeApps(userId:string):Promise<RuntimeAppRow[]>; listRuntimeAppsBySlot(slot:number):Promise<RuntimeAppRow[]>;
  saveRuntimeApp(row:RuntimeAppRow):Promise<void>; deleteRuntimeApp(userId:string,projectId:string):Promise<void>;
  listShards():Promise<RuntimeShardRow[]>; saveShard(row:RuntimeShardRow):Promise<void>; deleteShard(slot:number):Promise<void>;
  createBuildJob(row:BuildJobRow):Promise<void>; updateBuildJob(id:string,patch:Partial<BuildJobRow>):Promise<void>;
  findBuildJob(userId:string,id:string):Promise<BuildJobRow|null>; listBuildJobs(userId:string,limit?:number):Promise<BuildJobRow[]>;
  getBuildSeconds(userId:string,month:string):Promise<number>; addBuildSeconds(userId:string,month:string,seconds:number):Promise<void>;
  close():Promise<void>;
}
const isoNow=()=>new Date().toISOString();
type Row=Record<string,unknown>;
const appMap=(r:Row):RuntimeAppRow=>({
  id:String(r.id),userId:String(r.user_id),projectId:String(r.project_id),
  slot:r.slot===null||r.slot===undefined?null:Number(r.slot),sandboxId:(r.sandbox_id as string)??null,
  processId:(r.process_id as string)??null,port:Number(r.port),publicTokenHash:String(r.public_token_hash),
  publicTokenEncrypted:String(r.public_token_encrypted),previewBaseUrl:(r.preview_base_url as string)??null,
  previewTokenEncrypted:(r.preview_token_encrypted as string)??null,rootPath:String(r.root_path),
  status:String(r.status) as RuntimeAppRow['status'],lastRequestAt:(r.last_request_at as string)??null,
  createdAt:String(r.created_at),updatedAt:String(r.updated_at)
});
const keyMap=(r:Row):ApiKeyRow=>({id:String(r.id),userId:String(r.user_id),name:String(r.name),prefix:String(r.prefix),keyHash:String(r.key_hash),lastUsedAt:(r.last_used_at as string)??null,createdAt:String(r.created_at),revokedAt:(r.revoked_at as string)??null});
const shardMap=(r:Row):RuntimeShardRow=>({slot:Number(r.slot),sandboxId:String(r.sandbox_id),status:String(r.status),cpu:Number(r.cpu),memoryGb:Number(r.memory_gb),createdAt:String(r.created_at),updatedAt:String(r.updated_at),lastActiveAt:(r.last_active_at as string)??null});
const buildMap=(r:Row):BuildJobRow=>({id:String(r.id),userId:String(r.user_id),projectId:String(r.project_id),status:String(r.status),logs:String(r.logs??''),exitCode:r.exit_code===null?null:Number(r.exit_code),billedSeconds:Number(r.billed_seconds??0),startedAt:(r.started_at as string)??null,finishedAt:(r.finished_at as string)??null,createdAt:String(r.created_at),updatedAt:String(r.updated_at)});
const SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT NOT NULL,prefix TEXT NOT NULL,key_hash TEXT NOT NULL UNIQUE,last_used_at TEXT,created_at TEXT NOT NULL,revoked_at TEXT);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
CREATE TABLE IF NOT EXISTS project_files (project_id TEXT NOT NULL,path TEXT NOT NULL,content TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(project_id,path));
CREATE TABLE IF NOT EXISTS runtime_instances (slot INTEGER PRIMARY KEY,sandbox_id TEXT NOT NULL,status TEXT NOT NULL,cpu REAL NOT NULL,memory_gb REAL NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,last_active_at TEXT);
CREATE TABLE IF NOT EXISTS runtime_apps (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,project_id TEXT NOT NULL UNIQUE,slot INTEGER,sandbox_id TEXT,process_id TEXT,port INTEGER NOT NULL,public_token_hash TEXT NOT NULL UNIQUE,public_token_encrypted TEXT NOT NULL,preview_base_url TEXT,preview_token_encrypted TEXT,root_path TEXT NOT NULL,status TEXT NOT NULL,last_request_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_runtime_apps_user ON runtime_apps(user_id);
CREATE INDEX IF NOT EXISTS idx_runtime_apps_slot ON runtime_apps(slot);
CREATE TABLE IF NOT EXISTS build_jobs (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,project_id TEXT NOT NULL,status TEXT NOT NULL,logs TEXT NOT NULL DEFAULT '',exit_code INTEGER,billed_seconds INTEGER NOT NULL DEFAULT 0,started_at TEXT,finished_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_build_jobs_user ON build_jobs(user_id,created_at);
CREATE TABLE IF NOT EXISTS build_usage (user_id TEXT NOT NULL,month TEXT NOT NULL,used_seconds INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL,PRIMARY KEY(user_id,month));
`;
class SqlitePlatformStore implements PlatformStore {
  private db:NativeDatabase;
  constructor(path:string){if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});this.db=new DatabaseSync(path);this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');this.db.exec(SQLITE_SCHEMA);}
  async createApiKey(r:ApiKeyRow){this.db.prepare('INSERT INTO api_keys(id,user_id,name,prefix,key_hash,last_used_at,created_at,revoked_at) VALUES(?,?,?,?,?,?,?,?)').run(r.id,r.userId,r.name,r.prefix,r.keyHash,r.lastUsedAt,r.createdAt,r.revokedAt);}
  async listApiKeys(u:string){return (this.db.prepare('SELECT * FROM api_keys WHERE user_id=? ORDER BY created_at DESC').all(u) as Row[]).map(keyMap);}
  async findApiKeyByHash(h:string){const r=this.db.prepare('SELECT * FROM api_keys WHERE key_hash=? AND revoked_at IS NULL').get(h) as Row|undefined;return r?keyMap(r):null;}
  async touchApiKey(id:string){this.db.prepare('UPDATE api_keys SET last_used_at=? WHERE id=?').run(isoNow(),id);}
  async revokeApiKey(u:string,id:string){this.db.prepare('UPDATE api_keys SET revoked_at=? WHERE user_id=? AND id=? AND revoked_at IS NULL').run(isoNow(),u,id);}
  async saveProjectFiles(id:string,files:ProjectFile[]){const s=this.db.prepare('INSERT INTO project_files(project_id,path,content,updated_at) VALUES(?,?,?,?) ON CONFLICT(project_id,path) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at');this.db.exec('BEGIN IMMEDIATE');try{for(const f of files)s.run(id,f.path,f.content,isoNow());this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
  async listProjectFiles(id:string){return (this.db.prepare('SELECT path,content FROM project_files WHERE project_id=? ORDER BY path').all(id) as Row[]).map(r=>({path:String(r.path),content:String(r.content)}));}
  async getRuntimeAppByProject(u:string,p:string){const r=this.db.prepare('SELECT * FROM runtime_apps WHERE user_id=? AND project_id=?').get(u,p) as Row|undefined;return r?appMap(r):null;}
  async getRuntimeAppByTokenHash(h:string){const r=this.db.prepare('SELECT * FROM runtime_apps WHERE public_token_hash=?').get(h) as Row|undefined;return r?appMap(r):null;}
  async listRuntimeApps(u:string){return (this.db.prepare('SELECT * FROM runtime_apps WHERE user_id=? ORDER BY updated_at DESC').all(u) as Row[]).map(appMap);}
  async listRuntimeAppsBySlot(slot:number){return (this.db.prepare('SELECT * FROM runtime_apps WHERE slot=? AND status IN (?,?)').all(slot,'starting','running') as Row[]).map(appMap);}
  async saveRuntimeApp(r:RuntimeAppRow){this.db.prepare('INSERT INTO runtime_apps(id,user_id,project_id,slot,sandbox_id,process_id,port,public_token_hash,public_token_encrypted,preview_base_url,preview_token_encrypted,root_path,status,last_request_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET slot=excluded.slot,sandbox_id=excluded.sandbox_id,process_id=excluded.process_id,port=excluded.port,public_token_hash=excluded.public_token_hash,public_token_encrypted=excluded.public_token_encrypted,preview_base_url=excluded.preview_base_url,preview_token_encrypted=excluded.preview_token_encrypted,root_path=excluded.root_path,status=excluded.status,last_request_at=excluded.last_request_at,updated_at=excluded.updated_at').run(r.id,r.userId,r.projectId,r.slot,r.sandboxId,r.processId,r.port,r.publicTokenHash,r.publicTokenEncrypted,r.previewBaseUrl,r.previewTokenEncrypted,r.rootPath,r.status,r.lastRequestAt,r.createdAt,r.updatedAt);}
  async deleteRuntimeApp(u:string,p:string){this.db.prepare('DELETE FROM runtime_apps WHERE user_id=? AND project_id=?').run(u,p);}
  async listShards(){return (this.db.prepare('SELECT * FROM runtime_instances ORDER BY slot').all() as Row[]).map(shardMap);}
  async saveShard(r:RuntimeShardRow){this.db.prepare('INSERT INTO runtime_instances(slot,sandbox_id,status,cpu,memory_gb,created_at,updated_at,last_active_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(slot) DO UPDATE SET sandbox_id=excluded.sandbox_id,status=excluded.status,cpu=excluded.cpu,memory_gb=excluded.memory_gb,updated_at=excluded.updated_at,last_active_at=excluded.last_active_at').run(r.slot,r.sandboxId,r.status,r.cpu,r.memoryGb,r.createdAt,r.updatedAt,r.lastActiveAt);}
  async deleteShard(s:number){this.db.prepare('DELETE FROM runtime_instances WHERE slot=?').run(s);}
  async createBuildJob(r:BuildJobRow){this.db.prepare('INSERT INTO build_jobs(id,user_id,project_id,status,logs,exit_code,billed_seconds,started_at,finished_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(r.id,r.userId,r.projectId,r.status,r.logs,r.exitCode,r.billedSeconds,r.startedAt,r.finishedAt,r.createdAt,r.updatedAt);}
  async updateBuildJob(id:string,p:Partial<BuildJobRow>){const m:Record<string,string>={status:'status',logs:'logs',exitCode:'exit_code',billedSeconds:'billed_seconds',startedAt:'started_at',finishedAt:'finished_at',updatedAt:'updated_at'};const sets:string[]=[];const vals:unknown[]=[];for(const[k,v]of Object.entries(p)){if(m[k]){sets.push(m[k]+'=?');vals.push(v);}}if(!sets.length)return;vals.push(id);this.db.prepare('UPDATE build_jobs SET '+sets.join(',')+' WHERE id=?').run(...vals as never[]);}
  async findBuildJob(u:string,id:string){const r=this.db.prepare('SELECT * FROM build_jobs WHERE user_id=? AND id=?').get(u,id) as Row|undefined;return r?buildMap(r):null;}
  async listBuildJobs(u:string,l=20){return (this.db.prepare('SELECT * FROM build_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT ?').all(u,l) as Row[]).map(buildMap);}
  async getBuildSeconds(u:string,m:string){const r=this.db.prepare('SELECT used_seconds FROM build_usage WHERE user_id=? AND month=?').get(u,m) as {used_seconds:number}|undefined;return Number(r?.used_seconds??0);}
  async addBuildSeconds(u:string,m:string,s:number){this.db.prepare('INSERT INTO build_usage(user_id,month,used_seconds,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id,month) DO UPDATE SET used_seconds=build_usage.used_seconds+excluded.used_seconds,updated_at=excluded.updated_at').run(u,m,Math.max(0,Math.ceil(s)),isoNow());}
  async close(){this.db.close();}
}
type DbRow=Record<string,unknown>;
function keyDb(r:DbRow):ApiKeyRow{return {id:String(r.id),userId:String(r.user_id),name:String(r.name),prefix:String(r.prefix),keyHash:String(r.key_hash),lastUsedAt:(r.last_used_at as string)??null,createdAt:String(r.created_at),revokedAt:(r.revoked_at as string)??null};}
function appDb(r:DbRow):RuntimeAppRow{return appMap(r);}
function shardDb(r:DbRow):RuntimeShardRow{return shardMap(r);}
function buildDb(r:DbRow):BuildJobRow{return buildMap(r);}
function fail(e:{message:string}|null){if(e)throw new Error('Supabase platform store: '+e.message);}
class SupabasePlatformStore implements PlatformStore {
  private client:SupabaseClient;
  constructor(config:Config){this.client=createClient(config.supabaseUrl!,config.supabaseSecretKey!,{auth:{autoRefreshToken:false,persistSession:false}});}
  async createApiKey(r:ApiKeyRow){const {error}=await this.client.from('api_keys').insert({id:r.id,user_id:r.userId,name:r.name,prefix:r.prefix,key_hash:r.keyHash,last_used_at:r.lastUsedAt,created_at:r.createdAt,revoked_at:r.revokedAt});fail(error);}
  async listApiKeys(u:string){const {data,error}=await this.client.from('api_keys').select('*').eq('user_id',u).order('created_at',{ascending:false});fail(error);return (data??[]).map(x=>keyDb(x as DbRow));}
  async findApiKeyByHash(h:string){const {data,error}=await this.client.from('api_keys').select('*').eq('key_hash',h).is('revoked_at',null).maybeSingle();fail(error);return data?keyDb(data as DbRow):null;}
  async touchApiKey(id:string){const {error}=await this.client.from('api_keys').update({last_used_at:isoNow()}).eq('id',id);fail(error);}
  async revokeApiKey(u:string,id:string){const {error}=await this.client.from('api_keys').update({revoked_at:isoNow()}).eq('user_id',u).eq('id',id).is('revoked_at',null);fail(error);}
  async saveProjectFiles(p:string,fs:ProjectFile[]){if(!fs.length)return;const {error}=await this.client.from('project_files').upsert(fs.map(f=>({project_id:p,path:f.path,content:f.content,updated_at:isoNow()})),{onConflict:'project_id,path'});fail(error);}
  async listProjectFiles(p:string){const {data,error}=await this.client.from('project_files').select('path,content').eq('project_id',p).order('path');fail(error);return (data??[]).map(x=>({path:String(x.path),content:String(x.content)}));}
  async getRuntimeAppByProject(u:string,p:string){const {data,error}=await this.client.from('runtime_apps').select('*').eq('user_id',u).eq('project_id',p).maybeSingle();fail(error);return data?appDb(data as DbRow):null;}
  async getRuntimeAppByTokenHash(h:string){const {data,error}=await this.client.from('runtime_apps').select('*').eq('public_token_hash',h).maybeSingle();fail(error);return data?appDb(data as DbRow):null;}
  async listRuntimeApps(u:string){const {data,error}=await this.client.from('runtime_apps').select('*').eq('user_id',u).order('updated_at',{ascending:false});fail(error);return (data??[]).map(x=>appDb(x as DbRow));}
  async listRuntimeAppsBySlot(s:number){const {data,error}=await this.client.from('runtime_apps').select('*').eq('slot',s).in('status',['starting','running']);fail(error);return (data??[]).map(x=>appDb(x as DbRow));}
  async saveRuntimeApp(r:RuntimeAppRow){const {error}=await this.client.from('runtime_apps').upsert({id:r.id,user_id:r.userId,project_id:r.projectId,slot:r.slot,sandbox_id:r.sandboxId,process_id:r.processId,port:r.port,public_token_hash:r.publicTokenHash,public_token_encrypted:r.publicTokenEncrypted,preview_base_url:r.previewBaseUrl,preview_token_encrypted:r.previewTokenEncrypted,root_path:r.rootPath,status:r.status,last_request_at:r.lastRequestAt,created_at:r.createdAt,updated_at:r.updatedAt},{onConflict:'project_id'});fail(error);}
  async deleteRuntimeApp(u:string,p:string){const {error}=await this.client.from('runtime_apps').delete().eq('user_id',u).eq('project_id',p);fail(error);}
  async listShards(){const {data,error}=await this.client.from('runtime_instances').select('*').order('slot');fail(error);return (data??[]).map(x=>shardDb(x as DbRow));}
  async saveShard(r:RuntimeShardRow){const {error}=await this.client.from('runtime_instances').upsert({slot:r.slot,sandbox_id:r.sandboxId,status:r.status,cpu:r.cpu,memory_gb:r.memoryGb,created_at:r.createdAt,updated_at:r.updatedAt,last_active_at:r.lastActiveAt},{onConflict:'slot'});fail(error);}
  async deleteShard(s:number){const {error}=await this.client.from('runtime_instances').delete().eq('slot',s);fail(error);}
  async createBuildJob(r:BuildJobRow){const {error}=await this.client.from('build_jobs').insert({id:r.id,user_id:r.userId,project_id:r.projectId,status:r.status,logs:r.logs,exit_code:r.exitCode,billed_seconds:r.billedSeconds,started_at:r.startedAt,finished_at:r.finishedAt,created_at:r.createdAt,updated_at:r.updatedAt});fail(error);}
  async updateBuildJob(id:string,p:Partial<BuildJobRow>){const m:Record<string,string>={status:'status',logs:'logs',exitCode:'exit_code',billedSeconds:'billed_seconds',startedAt:'started_at',finishedAt:'finished_at',updatedAt:'updated_at'};const values:Record<string,unknown>={};for(const[k,v]of Object.entries(p))if(m[k])values[m[k]]=v;if(!Object.keys(values).length)return;const {error}=await this.client.from('build_jobs').update(values).eq('id',id);fail(error);}
  async findBuildJob(u:string,id:string){const {data,error}=await this.client.from('build_jobs').select('*').eq('user_id',u).eq('id',id).maybeSingle();fail(error);return data?buildDb(data as DbRow):null;}
  async listBuildJobs(u:string,l=20){const {data,error}=await this.client.from('build_jobs').select('*').eq('user_id',u).order('created_at',{ascending:false}).limit(l);fail(error);return (data??[]).map(x=>buildDb(x as DbRow));}
  async getBuildSeconds(u:string,m:string){const {data,error}=await this.client.from('build_usage').select('used_seconds').eq('user_id',u).eq('month',m).maybeSingle();fail(error);return Number(data?.used_seconds??0);}
  async addBuildSeconds(u:string,m:string,s:number){const {error}=await this.client.rpc('shipit_add_build_seconds',{p_user_id:u,p_month:m,p_seconds:Math.max(0,Math.ceil(s))});fail(error);}
  async close(){/* Supabase client has no explicit close. */}
}
export function createPlatformStore(config:Config):PlatformStore {
  return config.dbDriver==='supabase'?new SupabasePlatformStore(config):new SqlitePlatformStore(config.sqlitePath);
}
