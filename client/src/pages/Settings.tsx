import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { api } from '../api';
import { CONNECTION_LABELS, ConnectionType, CONN_TYPES } from '@shipit/shared';
interface ApiKey { id:string; name:string; prefix:string; lastUsedAt:string|null; createdAt:string; revokedAt:string|null; }
interface Usage { month:string; plan:string; buildMinutesUsed:number; buildMinutesLimit:number; buildMinutesRemaining:number; activeApps:number; }
export default function Settings() {
  const { me, user } = useAuth();const navigate=useNavigate();
  const [confirmDelete,setConfirmDelete]=useState(false),[deleting,setDeleting]=useState(false);
  const [err,setErr]=useState<string|null>(null),[keys,setKeys]=useState<ApiKey[]>([]);
  const [newKey,setNewKey]=useState<string|null>(null),[keyName,setKeyName]=useState('My MCP client');
  const [keyBusy,setKeyBusy]=useState(false),[usage,setUsage]=useState<Usage|null>(null);
  const [billingBusy,setBillingBusy]=useState(false),[billingError,setBillingError]=useState<string|null>(null);
  const conns=new Map((me?.connections??[]).map(c=>[c.type,c]));
  const load=async()=>{try{const [k,u]=await Promise.all([api<{keys:ApiKey[]}>('/api/keys'),api<Usage>('/api/billing/usage')]);setKeys(k.keys);setUsage(u);}catch(e){setErr(e instanceof Error?e.message:'Could not load settings.');}};
  useEffect(()=>{void load();},[]);
  const del=async()=>{setDeleting(true);setErr(null);try{await api('/api/account',{method:'DELETE'});navigate('/');}catch(e){setErr(e instanceof Error?e.message:'Failed to delete account.');}finally{setDeleting(false);}};
  const createKey=async()=>{setKeyBusy(true);setErr(null);setNewKey(null);try{const d=await api<{apiKey:string}>('/api/keys',{method:'POST',body:{name:keyName}});setNewKey(d.apiKey);await load();}catch(e){setErr(e instanceof Error?e.message:'Could not create key.');}finally{setKeyBusy(false);}};
  const revokeKey=async(id:string)=>{try{await api('/api/keys/'+id,{method:'DELETE'});await load();}catch(e){setErr(e instanceof Error?e.message:'Could not revoke key.');}};
  const checkout=async(planId:'pro'|'studio')=>{setBillingBusy(true);setBillingError(null);try{const d=await api<{purchaseUrl:string}>('/api/billing/checkout',{method:'POST',body:{planId}});window.location.assign(d.purchaseUrl);}catch(e){setBillingError(e instanceof Error?e.message:'Checkout failed.');setBillingBusy(false);}};
  const manage=async()=>{setBillingBusy(true);setBillingError(null);try{const d=await api<{url:string|null}>('/api/billing/manage');if(d.url)window.location.assign(d.url);else setBillingError('No membership management URL was returned.');}catch(e){setBillingError(e instanceof Error?e.message:'Could not open billing.');}finally{setBillingBusy(false);}};
  return <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
    <h1 className="text-2xl font-bold">Settings</h1>
    <section className="card"><h2 className="font-semibold">Account</h2><p className="mt-1 text-sm text-slate-500">{user?.email||'No email'} · plan: {user?.planId}</p></section>
    <section className="card"><h2 className="font-semibold">Connections</h2><div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{CONN_TYPES.map((t:ConnectionType)=>{const c=conns.get(t);return <div key={t} className="flex items-center justify-between py-2 text-sm"><span>{CONNECTION_LABELS[t]}</span><span className={c?.status==='connected'?'text-emerald-600':'text-slate-400'}>{c?.status==='connected'?'Connected':'Not connected'}</span></div>;})}</div></section>
    <section className="card"><h2 className="font-semibold">Billing and build usage</h2>
      {usage&&<><div className="mt-3 grid grid-cols-2 gap-3 text-sm"><div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900"><div className="text-slate-500">Build minutes</div><div className="mt-1 text-xl font-semibold">{usage.buildMinutesUsed} / {usage.buildMinutesLimit}</div></div><div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900"><div className="text-slate-500">Running apps</div><div className="mt-1 text-xl font-semibold">{usage.activeApps}</div></div></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full bg-brand-600" style={{width:Math.min(100,usage.buildMinutesUsed/Math.max(1,usage.buildMinutesLimit)*100)+'%'}}/></div><p className="mt-2 text-xs text-slate-500">{usage.buildMinutesRemaining} minutes remaining this month. Free includes 60 minutes.</p></>}
      <div className="mt-4 flex flex-wrap gap-2"><button className="btn-primary" disabled={billingBusy} onClick={()=>checkout('pro')}>Upgrade to Pro</button><button className="btn-secondary" disabled={billingBusy} onClick={()=>checkout('studio')}>Upgrade to Studio</button><button className="btn-secondary" disabled={billingBusy} onClick={manage}>Manage membership</button></div>{billingError&&<p className="mt-2 text-sm text-red-600">{billingError}</p>}
    </section>
    <section className="card"><h2 className="font-semibold">MCP API keys</h2><p className="mt-1 text-sm text-slate-500">Create one key per AI client. The secret is shown once. Connect using <code>/mcp?apiKey=YOUR_KEY</code> or a Bearer token.</p>
      {newKey&&<div className="mt-3 rounded-lg border border-emerald-300 p-3"><div className="text-sm font-medium">Copy your new key now</div><code className="mt-2 block break-all text-xs">{newKey}</code><button className="btn-secondary mt-2" onClick={()=>navigator.clipboard.writeText(newKey)}>Copy key</button></div>}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row"><input className="input flex-1" value={keyName} onChange={e=>setKeyName(e.target.value)} placeholder="Key name"/><button className="btn-primary" disabled={keyBusy||!keyName.trim()} onClick={createKey}>{keyBusy?'Creating…':'Create API key'}</button></div>
      <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">{keys.filter(k=>!k.revokedAt).map(k=><div key={k.id} className="flex items-center justify-between gap-3 py-2 text-sm"><div><div className="font-medium">{k.name}</div><div className="text-xs text-slate-400">{k.prefix}… · {k.lastUsedAt?'Last used '+new Date(k.lastUsedAt).toLocaleString():'Never used'}</div></div><button className="btn-secondary" onClick={()=>void revokeKey(k.id)}>Revoke</button></div>)}{keys.every(k=>k.revokedAt)&&<p className="py-2 text-sm text-slate-400">No active API keys.</p>}</div>
    </section>
    <section className="card"><h2 className="font-semibold">AI key</h2><p className="mt-1 text-sm text-slate-500">Bring your own OpenAI-compatible key on any plan. Manage it in your connections.</p></section>
    <section className="card border-red-200 dark:border-red-900"><h2 className="font-semibold text-red-600">Danger zone</h2><p className="mt-1 text-sm text-slate-500">Deleting your account removes Ship It data and revokes stored tokens. Your external repositories and services remain untouched.</p>{!confirmDelete?<button className="btn-danger mt-3" onClick={()=>setConfirmDelete(true)}>Delete account</button>:<div className="mt-3 flex items-center gap-3"><button className="btn-danger" disabled={deleting} onClick={del}>{deleting?'Deleting…':'Confirm delete'}</button><button className="btn-secondary" onClick={()=>setConfirmDelete(false)}>Cancel</button></div>}{err&&<p className="mt-2 text-sm text-red-600">{err}</p>}</section>
  </div>;
}
