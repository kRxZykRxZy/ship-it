/**
 * Stateless Streamable HTTP MCP endpoint.
 * Required compatibility form: POST /mcp?apiKey=shipit_...
 * Authorization: Bearer is also supported; secrets are hashed before lookup.
 */
import { Hono } from 'hono';
import { AppEnv } from '../middleware/auth.js';
import { sha256 } from '../lib/crypto.js';

type Json=string|number|boolean|null|Json[]|{[key:string]:Json};
type Rpc={jsonrpc?:string;id?:string|number|null;method?:string;params?:Record<string,unknown>};
const error=(id:Rpc['id'],code:number,message:string)=>({jsonrpc:'2.0',id:id??null,error:{code,message}});
const success=(id:Rpc['id'],result:unknown)=>({jsonrpc:'2.0',id:id??null,result});
const result=(value:unknown)=>({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value,isError:false});
const schemas=[
  {name:'create_app',description:'Create a new isolated app with optional source files.',inputSchema:{type:'object',properties:{name:{type:'string'},description:{type:'string'},files:{type:'array',items:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']}}},required:['name']}},
  {name:'list_apps',description:'List the authenticated user’s apps and runtime status.',inputSchema:{type:'object',properties:{}}},
  {name:'start_app',description:'Start an app in a shared ephemeral Daytona runtime.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'stop_app',description:'Stop an app and release its CPU and RAM allocation.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'restart_app',description:'Restart an app.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'get_app_status',description:'Get application runtime status and resource allocation.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'get_app_url',description:'Get the Ship It proxy URL for an app.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'get_app_logs',description:'Read recent application stdout/stderr logs.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'update_app_files',description:'Replace or add text source files in an app persistent source store.',inputSchema:{type:'object',properties:{projectId:{type:'string'},files:{type:'array',items:{type:'object',properties:{path:{type:'string'},content:{type:'string'}},required:['path','content']}}},required:['projectId','files']}},
  {name:'build_app',description:'Run a build in the dedicated shared 4-vCPU/8-GB ephemeral build worker.',inputSchema:{type:'object',properties:{projectId:{type:'string'}},required:['projectId']}},
  {name:'get_build_status',description:'Get status and logs for a previous build.',inputSchema:{type:'object',properties:{jobId:{type:'string'}},required:['jobId']}},
  {name:'get_usage',description:'Get current monthly build minutes and active app usage.',inputSchema:{type:'object',properties:{}}}
];
const requiredString=(a:Record<string,unknown>,key:string)=>{const v=a[key];if(typeof v!=='string'||!v.trim())throw new Error(key+' is required');return v.trim();};
const rateBuckets=new Map<string,{start:number;count:number}>();
function withinRate(userId:string):boolean{
  const now=Date.now(),bucket=rateBuckets.get(userId);
  if(!bucket||now-bucket.start>=60_000){rateBuckets.set(userId,{start:now,count:1});return true;}
  bucket.count++;return bucket.count<=120;
}
export const mcpRoutes=new Hono<AppEnv>();
mcpRoutes.get('/',c=>c.json({name:'Ship It MCP',endpoint:'/mcp',transport:'streamable-http',authentication:'apiKey query parameter or bearer token'}));
mcpRoutes.post('/',async c=>{
  const body=await c.req.json().catch(()=>null) as Rpc|null;
  if(!body||body.jsonrpc!=='2.0'||typeof body.method!=='string')return c.json(error(body?.id,-32600,'Invalid JSON-RPC request'),400);
  const id=body.id;
  if(body.method==='notifications/initialized')return c.body(null,202);
  const header=c.req.header('authorization')??'';
  const bearer=header.toLowerCase().startsWith('bearer ')?header.slice(7).trim():'';
  const apiKey=c.req.query('apiKey')||bearer;
  if(!apiKey)return c.json(error(id,-32001,'MCP API key required. Use /mcp?apiKey=... or Authorization: Bearer ...'),401);
  const store=c.get('providers').platformStore;
  const key=await store.findApiKeyByHash(sha256(apiKey));
  if(!key)return c.json(error(id,-32001,'Invalid or revoked MCP API key'),401);
  const user=await c.get('db').findUserById(key.userId);
  if(!user)return c.json(error(id,-32001,'MCP key owner no longer exists'),401);
  if(!withinRate(user.id))return c.json(error(id,-32005,'MCP rate limit exceeded (120 requests/minute)'),429);
  await store.touchApiKey(key.id);
  if(body.method==='initialize')return c.json(success(id,{
    protocolVersion:'2025-06-18',
    capabilities:{tools:{listChanged:false}},
    serverInfo:{name:'ship-it',version:'1.0.0'}
  }));
  if(body.method==='ping')return c.json(success(id,{}));
  if(body.method==='tools/list')return c.json(success(id,{tools:schemas}));
  if(body.method!=='tools/call')return c.json(error(id,-32601,'Method not found'));
  const params=body.params??{};
  const name=typeof params.name==='string'?params.name:'';
  const args=(params.arguments&&typeof params.arguments==='object'?params.arguments:{}) as Record<string,unknown>;
  try{
    const runtime=c.get('providers').runtime;
    let value:unknown;
    switch(name){
      case 'create_app':{
        const project=await runtime.createApp(user.id,requiredString(args,'name'),typeof args.description==='string'?args.description:null,Array.isArray(args.files)?args.files as {path:string;content:string}[]:undefined);
        value={project:{id:project.id,name:project.name,status:project.status}};
        break;
      }
      case 'list_apps':value={apps:await runtime.listApps(user.id)};break;
      case 'start_app':value=await runtime.startApp(user.id,requiredString(args,'projectId'));break;
      case 'stop_app':await runtime.stopApp(user.id,requiredString(args,'projectId'));value={ok:true,status:'stopped'};break;
      case 'restart_app':{
        const projectId=requiredString(args,'projectId');await runtime.stopApp(user.id,projectId);value=await runtime.startApp(user.id,projectId);break;
      }
      case 'get_app_status':value=await runtime.getAppStatus(user.id,requiredString(args,'projectId'));break;
      case 'get_app_url':{
        const status=await runtime.getAppStatus(user.id,requiredString(args,'projectId'));
        value={url:status.url,status:status.status};break;
      }
      case 'get_app_logs':value={logs:await runtime.getAppLogs(user.id,requiredString(args,'projectId'))};break;
      case 'update_app_files':{
        if(!Array.isArray(args.files))throw new Error('files must be an array');
        await runtime.saveProjectFiles(user.id,requiredString(args,'projectId'),args.files as {path:string;content:string}[]);
        value={ok:true,files:args.files.length};break;
      }
      case 'build_app':value={job:await runtime.buildApp(user.id,requiredString(args,'projectId'))};break;
      case 'get_build_status':value={job:await runtime.getBuildStatus(user.id,requiredString(args,'jobId'))};break;
      case 'get_usage':value=await runtime.getUsage(user.id);break;
      default:return c.json(error(id,-32602,'Unknown tool: '+name));
    }
    return c.json(success(id,result(value)));
  }catch(e){
    const message=e instanceof Error?e.message:'Tool execution failed';
    return c.json(success(id,{content:[{type:'text',text:message}],isError:true}));
  }
});
