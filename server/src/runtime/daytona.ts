import type { Config } from '../config.js';

export interface DaytonaSandbox { id:string; state:string; }
export interface DaytonaCommand { result:string; exitCode:number; }
export interface DaytonaPreview { url:string; token:string; }

/** Small REST adapter around Daytona Cloud. Control-plane calls use the API key;
 * Toolbox calls intentionally use Daytona's documented sandbox toolbox proxy.
 */
export class DaytonaClient {
  constructor(private config:Config){}
  private async control<T>(path:string,init:RequestInit={}):Promise<T>{
    if(!this.config.daytonaApiKey)throw new Error('DAYTONA_API_KEY is not configured');
    const response=await fetch(new URL(path,this.config.daytonaApiBase),{
      ...init,
      headers:{
        authorization:'Bearer '+this.config.daytonaApiKey,
        accept:'application/json',
        ...(init.body?{'content-type':'application/json'}:{}),
        ...init.headers
      }
    });
    const body=await response.text();
    if(!response.ok)throw new Error('Daytona API '+response.status+': '+body.slice(0,1200));
    return (body?JSON.parse(body):{}) as T;
  }
  async createSandbox(name:string,cpu:number,memory:number,disk:number,kind:'runtime'|'build'):Promise<DaytonaSandbox>{
    const params:Record<string,unknown>={
      name,language:'typescript',ephemeral:true,autoStopInterval:0,autoDeleteInterval:0,
      resources:{cpu,memory,disk},
      labels:{managed_by:'ship-it',kind}
    };
    if(this.config.daytonaImage)params.image=this.config.daytonaImage;
    if(this.config.daytonaTarget)params.target=this.config.daytonaTarget;
    const data=await this.control<Record<string,unknown>>('/api/sandbox',{method:'POST',body:JSON.stringify(params)});
    const id=String(data.id??data.sandboxId??data.sandbox_id??'');
    if(!id)throw new Error('Daytona created a sandbox but did not return an id');
    return {id,state:String(data.state??'started')};
  }
  async stopSandbox(id:string):Promise<void>{
    await this.control('/api/sandbox/'+encodeURIComponent(id)+'/stop',{method:'POST'});
  }
  async deleteSandbox(id:string):Promise<void>{
    await this.control('/api/sandbox/'+encodeURIComponent(id),{method:'DELETE'});
  }
  async resizeSandbox(id:string,cpu:number,memory:number,disk:number):Promise<void>{
    await this.control('/api/sandbox/'+encodeURIComponent(id)+'/resize',{method:'POST',body:JSON.stringify({cpu,memory,disk})});
  }
  async getPreview(id:string,port:number):Promise<DaytonaPreview>{
    const data=await this.control<Record<string,unknown>>('/api/sandbox/'+encodeURIComponent(id)+'/ports/'+port+'/preview-url');
    const url=String(data.url??data.previewUrl??'');
    const token=String(data.token??data.previewToken??'');
    if(!url||!token)throw new Error('Daytona preview response did not contain both url and token');
    return {url,token};
  }
  async execute(id:string,command:string,cwd='workspace',timeout=30):Promise<DaytonaCommand>{
    const endpoint=new URL('/toolbox/'+encodeURIComponent(id)+'/process/execute',this.config.daytonaToolboxBase);
    const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({command,cwd,timeout})});
    const body=await response.text();
    if(!response.ok)throw new Error('Daytona process execution '+response.status+': '+body.slice(0,1000));
    const data=JSON.parse(body) as Record<string,unknown>;
    return {result:String(data.result??data.stdout??''),exitCode:Number(data.exitCode??data.exit_code??0)};
  }
}
