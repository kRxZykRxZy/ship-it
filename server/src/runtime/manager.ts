import { randomUUID } from 'node:crypto';
import { encrypt, decrypt, randomToken, sha256 } from '../lib/crypto.js';
import type { Config } from '../config.js';
import type { Database, ProjectRow } from '../db/types.js';
import type { PlatformStore, RuntimeAppRow, RuntimeShardRow, ProjectFile, BuildJobRow } from './platform-store.js';
import { DaytonaClient } from './daytona.js';

const isoNow=()=>new Date().toISOString();
const quote=(s:string)=>"'"+s.replace(/'/g,"'\\''")+"'";
const defaultFiles=():ProjectFile[]=>{
  const serverJs=[
    "const http = require('node:http');",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const root = path.join(__dirname, 'public');",
    "const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};",
    "http.createServer((req,res)=>{let p=decodeURIComponent((req.url||'/').split('?')[0]);if(p==='/'||p.endsWith('/'))p+='index.html';const file=path.resolve(root,'.'+p);if(!file.startsWith(root+path.sep)){res.writeHead(403).end('Forbidden');return;}fs.readFile(file,(err,data)=>{if(err){res.writeHead(404).end('Not found');return;}res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream','x-content-type-options':'nosniff'}).end(data);});}).listen(Number(process.env.PORT)||3000,'0.0.0.0');"
  ].join('\n');
  return [
    {path:'package.json',content:JSON.stringify({name:'ship-it-app',version:'1.0.0',private:true,scripts:{start:'node server.js',build:'echo build completed'}},null,2)},
    {path:'server.js',content:serverJs},
    {path:'public/index.html',content:'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your Ship It app</title><style>body{font:16px system-ui;background:#0b1020;color:#edf2ff;display:grid;min-height:100vh;place-items:center;margin:0}.card{max-width:620px;padding:40px;border:1px solid #28324b;border-radius:18px;background:#111a2e}h1{font-size:2rem;margin-top:0}p{color:#a9b6d0}</style></head><body><main class="card"><h1>Your app is running 🚀</h1><p>This starter app is running in an ephemeral Ship It runtime. Edit your source files and rebuild to replace this page.</p></main></body></html>'}
  ];
};
const tenantCgroup=(projectId:string)=>'/sys/fs/cgroup/shipit-tenants/'+projectId.replace(/[^a-zA-Z0-9_-]/g,'');
const prepareTenantCgroup=(projectId:string)=>{
  const group=tenantCgroup(projectId);
  return "set -eu; test -f /sys/fs/cgroup/cgroup.controllers; controllers=$(cat /sys/fs/cgroup/cgroup.controllers); echo \\"$controllers\\" | grep -qw cpu; echo \\"$controllers\\" | grep -qw memory; echo '+cpu +memory' > /sys/fs/cgroup/cgroup.subtree_control; mkdir -p /sys/fs/cgroup/shipit-tenants; echo '+cpu +memory' > /sys/fs/cgroup/shipit-tenants/cgroup.subtree_control; mkdir -p "+quote(group)+"; printf '25000 100000' > "+quote(group+'/cpu.max')+"; printf '1073741824' > "+quote(group+'/memory.max')+"; printf '0' > "+quote(group+'/memory.swap.max')+"; printf '128' > "+quote(group+'/pids.max');
};
const cleanupTenantCgroup=(projectId:string)=>{
  const group=tenantCgroup(projectId);
  return "if test -f "+quote(group+'/cgroup.kill')+"; then echo 1 > "+quote(group+'/cgroup.kill')+"; fi; rmdir "+quote(group)+" 2>/dev/null || true";
};
function safePath(path:string):string {
  const p=path.replace(/\\/g,'/').replace(/^\.\/+/,'');
  if(!p||p.startsWith('/')||p.split('/').some(x=>x==='..'||x==='')||p.includes('\0'))throw new Error('Unsafe project file path: '+path);
  if(p.split('/').some(x=>x==='.git'||x==='.ssh')||p==='.env'||p.startsWith('.env.'))throw new Error('Protected project file path: '+path);
  return p;
}
function validateFiles(input:ProjectFile[]):ProjectFile[] {
  if(input.length<1||input.length>100)throw new Error('An app must contain between 1 and 100 files');
  let bytes=0;
  const out=input.map(f=>{const path=safePath(f.path);if(typeof f.content!=='string')throw new Error('File content must be text');bytes+=Buffer.byteLength(f.content);if(Buffer.byteLength(f.content)>1024*1024)throw new Error('A project file exceeds 1 MiB');return {path,content:f.content};});
  if(bytes>4*1024*1024)throw new Error('Project source exceeds the 4 MiB upload limit');
  if(new Set(out.map(x=>x.path)).size!==out.length)throw new Error('Duplicate project file paths are not allowed');
  return out;
}
const bwrap=(root:string,port:number,command:string)=>[
  'bwrap --die-with-parent --unshare-user --unshare-pid --unshare-ipc --unshare-uts',
  '--ro-bind /usr /usr --ro-bind /usr/local /usr/local --ro-bind /bin /bin',
  '--ro-bind /lib /lib --ro-bind /lib64 /lib64 --ro-bind /etc /etc',
  '--proc /proc --dev /dev --tmpfs /tmp',
  '--bind '+quote(root)+' /app --chdir /app --setenv HOME /tmp --setenv PORT '+port,
  '--setenv NODE_OPTIONS '+quote('--max-old-space-size=768')+' -- '+command
].join(' ');

export class RuntimeManager {
  private daytona:DaytonaClient|null;
  private locks=new Map<string,Promise<RuntimeAppRow>>();
  private allocationChain:Promise<void>=Promise.resolve();
  private buildRunning=false;
  private reservations=new Map<number,Set<number>>();
  private reaper:ReturnType<typeof setInterval>|null=null;
  constructor(private config:Config,private db:Database,private store:PlatformStore){
    this.daytona=config.runtimeProvider==='daytona'?new DaytonaClient(config):null;
  }
  startReaper():void {
    if(this.reaper)return;
    this.reaper=setInterval(()=>{void this.reconcileIdle().catch(e=>console.error('Runtime reaper failed:',e));},30_000);
    this.reaper.unref?.();
    void this.reconcileIdle().catch(e=>console.error('Runtime reconciliation failed:',e));
  }
  async close():Promise<void>{
    if(this.reaper)clearInterval(this.reaper);
    this.reaper=null;
    await this.store.close();
  }
  private async allocationLock<T>(fn:()=>Promise<T>):Promise<T>{
    let release!:()=>void;
    const previous=this.allocationChain;
    this.allocationChain=new Promise<void>(resolve=>{release=resolve;});
    await previous;
    try{return await fn();}finally{release();}
  }
  async ensureProjectFiles(projectId:string,files?:ProjectFile[]):Promise<void>{
    const existing=await this.store.listProjectFiles(projectId);
    if(existing.length)return;
    await this.store.saveProjectFiles(projectId,validateFiles(files?.length?files:defaultFiles()));
  }
  async saveProjectFiles(userId:string,projectId:string,files:ProjectFile[]):Promise<void>{
    await this.assertProjectOwner(userId,projectId);
    await this.store.saveProjectFiles(projectId,validateFiles(files));
  }
  private async assertProjectOwner(userId:string,projectId:string):Promise<ProjectRow>{
    const project=await this.db.findProjectById(projectId);
    if(!project||project.userId!==userId)throw new Error('Project not found');
    return project;
  }
  private async desiredPlan(userId:string){
    const user=await this.db.findUserById(userId);
    const sub=await this.db.getSubscription(userId);
    const id=(sub?.status==='active'||sub?.status==='trialing')?sub.planId:(user?.planId??'free');
    return id;
  }
  private maxTenantsPerShard():number{
    const cpu=Math.floor((this.config.daytonaRuntimeCpu-0.5)/0.25);
    const ram=Math.floor(this.config.daytonaRuntimeMemoryGb-1);
    return Math.max(1,Math.min(cpu,ram,7));
  }
  private async ensureShardCapacity(shard:RuntimeShardRow,tenantCount:number):Promise<RuntimeShardRow>{
    const targetCpu=Math.min(this.config.daytonaRuntimeCpu,Math.max(1,Math.ceil(0.75+tenantCount*0.25)));
    const targetMemory=Math.min(this.config.daytonaRuntimeMemoryGb,Math.max(2,tenantCount+1));
    let cpu=shard.cpu,memory=shard.memoryGb;
    if(this.daytona&&(targetCpu>cpu||targetMemory>memory)){
      await this.daytona.resizeSandbox(shard.sandboxId,Math.max(cpu,targetCpu),Math.max(memory,targetMemory),this.config.daytonaRuntimeDiskGb);
      cpu=Math.max(cpu,targetCpu);memory=Math.max(memory,targetMemory);
    }
    const updated={...shard,cpu,memoryGb:memory,status:'started',updatedAt:isoNow(),lastActiveAt:isoNow()};
    await this.store.saveShard(updated);
    return updated;
  }
  private async reserveShard():Promise<{shard:RuntimeShardRow;port:number}>{
    return this.allocationLock(async()=>{
      const shards=await this.store.listShards();
      for(const shard of shards){
        const apps=await this.store.listRuntimeAppsBySlot(shard.slot);
        const reserved=this.reservations.get(shard.slot)??new Set<number>();
        if(apps.length+reserved.size>=this.maxTenantsPerShard())continue;
        const current=await this.ensureShardCapacity(shard,apps.length+reserved.size+1);
        const used=new Set([...apps.map(a=>a.port),...reserved]);
        let port=31000+current.slot*100;
        while(used.has(port)&&port<31100+current.slot*100)port++;
        if(port>=31100+current.slot*100)continue;
        reserved.add(port);this.reservations.set(shard.slot,reserved);
        return {shard:current,port};
      }
      const occupied=new Set(shards.map(s=>s.slot));
      let slot=-1;for(let i=0;i<this.config.daytonaMaxSandboxes;i++){if(!occupied.has(i)){slot=i;break;}}
      if(slot<0)throw new Error('All global runtime slots are busy. Try again when an application becomes idle.');
      const cpu=Math.min(this.config.daytonaRuntimeCpu,2);
      const memory=Math.min(this.config.daytonaRuntimeMemoryGb,Math.max(2,Math.min(4,this.config.daytonaRuntimeMemoryGb)));
      const createdAt=isoNow();
      const sandbox=this.daytona
        ? await this.daytona.createSandbox('shipit-runtime-'+slot,cpu,memory,this.config.daytonaRuntimeDiskGb,'runtime')
        : {id:'mock-runtime-'+slot+'-'+randomUUID(),state:'started'};
      const shard:RuntimeShardRow={slot,sandboxId:sandbox.id,status:'started',cpu,memoryGb:memory,createdAt,updatedAt:createdAt,lastActiveAt:createdAt};
      await this.store.saveShard(shard);
      const port=31000+slot*100;this.reservations.set(slot,new Set([port]));
      return {shard,port};
    });
  }
  async createApp(userId:string,name:string,description:string|null,files?:ProjectFile[]){
    const [count,sub,user]=await Promise.all([this.db.countProjects(userId),this.db.getSubscription(userId),this.db.findUserById(userId)]);
    const planId=(sub?.status==='active'||sub?.status==='trialing')?sub.planId:(user?.planId??'free');
    const {PLANS}=await import('@shipit/shared');
    const plan=PLANS[planId as keyof typeof PLANS]??PLANS.free;
    if(count>=plan.projects)throw new Error('Project limit reached for your plan');
    const project=await this.db.createProject({id:randomUUID(),userId,name:name.trim().slice(0,80),description,stack:'node-app'});
    await this.ensureProjectFiles(project.id,files);
    return project;
  }
  async startApp(userId:string,projectId:string):Promise<{status:string;url:string;projectId:string;slot:number|null;cpu:number;memoryGb:number}>{
    const key=userId+':'+projectId;
    const inFlight=this.locks.get(key);
    if(inFlight){const row=await inFlight;return this.publicRuntimeResult(row);}
    const promise=this.startAppInternal(userId,projectId);
    this.locks.set(key,promise);
    try{return this.publicRuntimeResult(await promise);}finally{this.locks.delete(key);}
  }
  private publicRuntimeResult(row:RuntimeAppRow){
    const url=this.config.appUrl.replace(/\/+$/,'')+'/app/'+decrypt(this.config.encryptionKey,row.publicTokenEncrypted);
    return {status:row.status,url,projectId:row.projectId,slot:row.slot,cpu:row.slot===null?0:0.25,memoryGb:row.slot===null?0:1};
  }
  private async startAppInternal(userId:string,projectId:string):Promise<RuntimeAppRow>{
    await this.assertProjectOwner(userId,projectId);
    const old=await this.store.getRuntimeAppByProject(userId,projectId);
    if(old?.status==='running'&&old.sandboxId)return old;
    await this.ensureProjectFiles(projectId);
    const files=await this.store.listProjectFiles(projectId);
    const {shard,port}=await this.reserveShard();
    const token=old?decrypt(this.config.encryptionKey,old.publicTokenEncrypted):randomToken(32);
    const rootPath=old?.rootPath??('workspace/ship-it/'+userId+'/'+projectId);
    const ts=isoNow();
    const row:RuntimeAppRow={
      id:old?.id??randomUUID(),userId,projectId,slot:shard.slot,sandboxId:shard.sandboxId,
      processId:null,port,publicTokenHash:old?.publicTokenHash??sha256(token),
      publicTokenEncrypted:old?.publicTokenEncrypted??encrypt(this.config.encryptionKey,token),
      previewBaseUrl:null,previewTokenEncrypted:null,rootPath,status:'starting',
      lastRequestAt:ts,createdAt:old?.createdAt??ts,updatedAt:ts
    };
    try{
      await this.store.saveRuntimeApp(row);
      this.releaseReservation(shard.slot,port);
      if(!this.daytona){row.status='running';row.updatedAt=isoNow();await this.store.saveRuntimeApp(row);return row;}
      await this.writeFiles(shard.sandboxId,rootPath,files);
      const preflightCommand='command -v bwrap && bwrap --unshare-user --unshare-pid --ro-bind /usr /usr --proc /proc true && sh -c '+quote(prepareTenantCgroup(projectId));
      const check=await this.daytona.execute(shard.sandboxId,preflightCommand,'workspace',15);
      if(check.exitCode!==0)throw new Error('Runtime image must provide bubblewrap, unprivileged user namespaces, and writable delegated cgroup v2 CPU/memory controllers. Build the configured Daytona image from Dockerfile.daytona-runtime.');
      const packageFile=files.find(f=>f.path==='package.json');
      let scripts:Record<string,string>={};
      if(packageFile){try{scripts=JSON.parse(packageFile.content).scripts??{};}catch{throw new Error('package.json is invalid JSON');}}
      const install=bwrap(rootPath,port,'npm install --no-audit --no-fund');
      const installed=await this.daytona.execute(shard.sandboxId,install,'workspace',600);
      if(installed.exitCode!==0)throw new Error('Dependency installation failed: '+installed.result.slice(-1600));
      const startCommand=scripts.start?'npm run start':scripts.dev?'npm run dev -- --host 0.0.0.0 --port '+port:'node server.js';
      const isolated='echo $ > '+quote(tenantCgroup(projectId)+'/cgroup.procs')+'; exec '+bwrap(rootPath,port,startCommand);
      const launch='mkdir -p '+quote(rootPath+'/.shipit')+' && nohup sh -c '+quote(isolated)+' > '+quote(rootPath+'/.shipit/app.log')+' 2>&1 < /dev/null & echo $!';
      const started=await this.daytona.execute(shard.sandboxId,launch,'workspace',15);
      if(started.exitCode!==0)throw new Error('Application process failed to launch: '+started.result);
      row.processId=started.result.trim().split(/\s+/).pop()??null;
      const preview=await this.daytona.getPreview(shard.sandboxId,port);
      row.previewBaseUrl=preview.url;row.previewTokenEncrypted=encrypt(this.config.encryptionKey,preview.token);
      row.status='running';row.lastRequestAt=isoNow();row.updatedAt=isoNow();
      await this.store.saveRuntimeApp(row);
      return row;
    }catch(e){
      this.releaseReservation(shard.slot,port);
      row.status='error';row.updatedAt=isoNow();await this.store.saveRuntimeApp(row);
      await this.releaseEmptyShard(shard.slot).catch(()=>{});
      throw e;
    }
  }
  private async writeFiles(sandboxId:string,rootPath:string,files:ProjectFile[]):Promise<void>{
    if(!this.daytona) return;
    const mkdir=await this.daytona.execute(sandboxId,'mkdir -p '+quote(rootPath)+' '+quote(rootPath+'/.shipit'),'workspace',20);
    if(mkdir.exitCode!==0)throw new Error('Could not prepare ephemeral app workspace');
    for(const f of files){
      const target=rootPath+'/'+safePath(f.path);
      const dir=target.slice(0,target.lastIndexOf('/'));
      const encoded=Buffer.from(f.content,'utf8').toString('base64');
      const cmd='mkdir -p '+quote(dir)+' && printf %s '+quote(encoded)+' | base64 -d > '+quote(target);
      const uploaded=await this.daytona.execute(sandboxId,cmd,'workspace',20);
      if(uploaded.exitCode!==0)throw new Error('Could not write project file '+f.path);
    }
  }
  private releaseReservation(slot:number,port:number):void{
    const reserved=this.reservations.get(slot);if(!reserved)return;reserved.delete(port);if(reserved.size===0)this.reservations.delete(slot);
  }
  private async releaseEmptyShard(slot:number):Promise<void>{
    const apps=await this.store.listRuntimeAppsBySlot(slot);
    if(apps.length)return;
    const shard=(await this.store.listShards()).find(s=>s.slot===slot);
    if(!shard)return;
    if(this.daytona){try{await this.daytona.stopSandbox(shard.sandboxId);}catch{/* An ephemeral sandbox may already have stopped and been deleted. */}}
    await this.store.deleteShard(slot);
  }
  async stopApp(userId:string,projectId:string):Promise<void>{
    const app=await this.store.getRuntimeAppByProject(userId,projectId);
    if(!app)return;
    const slot=app.slot;
    const sandboxId=app.sandboxId;
    if(this.daytona&&sandboxId){
      await this.daytona.execute(sandboxId,cleanupTenantCgroup(projectId),app.rootPath,10).catch(()=>{});
      if(app.processId)await this.daytona.execute(sandboxId,'kill '+Number(app.processId)+' 2>/dev/null || true',app.rootPath,10).catch(()=>{});
    }
    app.status='stopped';app.processId=null;app.sandboxId=null;app.slot=null;
    app.previewBaseUrl=null;app.previewTokenEncrypted=null;app.lastRequestAt=null;app.updatedAt=isoNow();
    await this.store.saveRuntimeApp(app);
    if(slot!==null)await this.releaseEmptyShard(slot);
  }
  async getAppStatus(userId:string,projectId:string){
    await this.assertProjectOwner(userId,projectId);
    const app=await this.store.getRuntimeAppByProject(userId,projectId);
    if(!app)return {status:'stopped',url:null,slot:null};
    return {status:app.status,url:this.config.appUrl.replace(/\/+$/,'')+'/app/'+decrypt(this.config.encryptionKey,app.publicTokenEncrypted),slot:app.slot,updatedAt:app.updatedAt};
  }
  async listApps(userId:string){
    const [projects,apps]=await Promise.all([this.db.listProjects(userId),this.store.listRuntimeApps(userId)]);
    const byProject=new Map(apps.map(a=>[a.projectId,a]));
    return projects.map(p=>{const a=byProject.get(p.id);return {id:p.id,name:p.name,status:a?.status??'stopped',url:a?this.config.appUrl.replace(/\/+$/,'')+'/app/'+decrypt(this.config.encryptionKey,a.publicTokenEncrypted):null};});
  }
  async getAppLogs(userId:string,projectId:string):Promise<string>{
    const app=await this.store.getRuntimeAppByProject(userId,projectId);
    if(!app||app.status!=='running'||!app.sandboxId)return 'Application is not running.';
    if(!this.daytona)return 'Mock runtime does not produce application logs.';
    const r=await this.daytona.execute(app.sandboxId,'tail -n 200 '+quote(app.rootPath+'/.shipit/app.log'),app.rootPath,15);
    return r.result;
  }
  async proxyPublicRequest(token:string,request:Request):Promise<Response>{
    if(!/^[A-Za-z0-9_-]{32,128}$/.test(token))return new Response('Not found',{status:404});
    const app=await this.store.getRuntimeAppByTokenHash(sha256(token));
    if(!app)return new Response('Not found',{status:404});
    if(!app.previewBaseUrl||!app.previewTokenEncrypted||app.status!=='running'){
      try{await this.startApp(app.userId,app.projectId);}catch(e){return new Response('Application could not start: '+(e instanceof Error?e.message:'runtime error'),{status:503,headers:{'retry-after':'10'}});}
    }
    const current=await this.store.getRuntimeAppByProject(app.userId,app.projectId);
    if(!current?.previewBaseUrl||!current.previewTokenEncrypted)return new Response('Application is starting',{status:503,'headers':{'retry-after':'5'}});
    await this.touchRequest(current);
    const incoming=new URL(request.url);
    const prefix='/app/'+token;
    const path=incoming.pathname.slice(prefix.length)||'/';
    const target=new URL(path+incoming.search,current.previewBaseUrl);
    const headers=new Headers(request.headers);
    headers.delete('host');headers.delete('connection');headers.delete('content-length');
    headers.set('X-Daytona-Preview-Token',decrypt(this.config.encryptionKey,current.previewTokenEncrypted));
    headers.set('X-Forwarded-Host',incoming.host);
    try{
      const upstream=await fetch(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual',...(request.body?{duplex:'half' as const}:{})});
      const responseHeaders=new Headers(upstream.headers);
      responseHeaders.delete('transfer-encoding');responseHeaders.delete('connection');
      responseHeaders.set('cache-control','no-store');
      return new Response(upstream.body,{status:upstream.status,statusText:upstream.statusText,headers:responseHeaders});
    }catch{return new Response('Runtime upstream unavailable',{status:502});}
  }
  private async touchRequest(app:RuntimeAppRow):Promise<void>{app.lastRequestAt=isoNow();app.updatedAt=isoNow();await this.store.saveRuntimeApp(app);}
  async reconcileIdle():Promise<void>{
    const cutoff=Date.now()-this.config.daytonaIdleMinutes*60_000;
    const shards=await this.store.listShards();
    for(const shard of shards){
      const apps=await this.store.listRuntimeAppsBySlot(shard.slot);
      for(const app of apps){
        const last=Date.parse(app.lastRequestAt??app.updatedAt);
        if(Number.isFinite(last)&&last<cutoff)await this.stopApp(app.userId,app.projectId);
      }
      await this.releaseEmptyShard(shard.slot);
    }
  }
  async buildApp(userId:string,projectId:string):Promise<BuildJobRow>{
    await this.assertProjectOwner(userId,projectId);
    if(this.buildRunning)throw new Error('The shared build worker is busy. Retry shortly.');
    if(!this.daytona)throw new Error('Build execution requires RUNTIME_PROVIDER=daytona and a configured Daytona API key.');
    const planId=await this.desiredPlan(userId);
    const allowance=planId==='free'?this.config.buildMinutesFree*60:planId==='pro'?300*60:900*60;
    const month=isoNow().slice(0,7);
    const used=await this.store.getBuildSeconds(userId,month);
    const remaining=Math.max(0,allowance-used);
    if(remaining<1)throw new Error('Monthly build-minute allowance exhausted.');
    this.buildRunning=true;
    const id=randomUUID(),startedAt=isoNow();
    const job:BuildJobRow={id,userId,projectId,status:'running',logs:'Build queued and started.',exitCode:null,billedSeconds:0,startedAt,finishedAt:null,createdAt:startedAt,updatedAt:startedAt};
    await this.store.createBuildJob(job);
    let sandboxId:string|null=null,exitCode=1,logs='';
    const start=Date.now();
    try{
      await this.ensureProjectFiles(projectId);
      const files=await this.store.listProjectFiles(projectId);
      const sandbox=await this.daytona.createSandbox('shipit-build-'+id.slice(0,8),4,8,10,'build');
      sandboxId=sandbox.id;
      await this.writeFiles(sandboxId,'workspace/build/'+id,files);
      const root='workspace/build/'+id;
      const preflight=await this.daytona.execute(sandboxId,'command -v bwrap && bwrap --unshare-user --unshare-pid --ro-bind /usr /usr --proc /proc true','workspace',15);
      if(preflight.exitCode!==0)throw new Error('Build image lacks bubblewrap/user namespace support.');
      const install=await this.daytona.execute(sandboxId,bwrap(root,3000,'npm install --no-audit --no-fund'),root,Math.min(600,remaining));
      if(install.exitCode!==0){exitCode=install.exitCode;logs=install.result;throw new Error('Dependency installation failed');}
      const build=await this.daytona.execute(sandboxId,bwrap(root,3000,'npm run build'),root,remaining);
      exitCode=build.exitCode;logs=install.result+'\n'+build.result;
      if(exitCode!==0)throw new Error('Build command failed');
      job.status='succeeded';
    }catch(e){
      job.status='failed';logs=(logs+'\n'+(e instanceof Error?e.message:'Build failed')).slice(-20000);
    }finally{
      const seconds=Math.max(1,Math.min(remaining,Math.ceil((Date.now()-start)/1000)));
      await this.store.addBuildSeconds(userId,month,seconds);
      job.billedSeconds=seconds;job.logs=logs.slice(-20000);job.exitCode=exitCode;job.finishedAt=isoNow();job.updatedAt=job.finishedAt;
      await this.store.updateBuildJob(id,{status:job.status,logs:job.logs,exitCode,billedSeconds:seconds,finishedAt:job.finishedAt,updatedAt:job.updatedAt});
      if(sandboxId){try{await this.daytona.stopSandbox(sandboxId);}catch{/* Ephemeral sandbox may already be gone. */}}
      this.buildRunning=false;
    }
    return job;
  }
  async getBuildStatus(userId:string,id:string){const job=await this.store.findBuildJob(userId,id);if(!job)throw new Error('Build not found');return job;}
  async getUsage(userId:string){
    const month=isoNow().slice(0,7),plan=await this.desiredPlan(userId);
    const allowance=plan==='free'?this.config.buildMinutesFree:plan==='pro'?300:900;
    const used=await this.store.getBuildSeconds(userId,month);
    return {month,plan,buildMinutesUsed:Math.ceil(used/60),buildMinutesLimit:allowance,buildMinutesRemaining:Math.max(0,allowance-Math.ceil(used/60)),activeApps:(await this.store.listRuntimeApps(userId)).filter(a=>a.status==='running').length};
  }
}
export { defaultFiles };
