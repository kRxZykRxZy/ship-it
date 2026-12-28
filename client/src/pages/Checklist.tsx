import { useState } from 'react';
import { CheckCircle2, AlertCircle, XCircle, Wrench, TestTube, Link2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { ConnectionDTO, ConnectionType, CONNECTION_LABELS } from '@shipit/shared';
import { api } from '../api';

const STATUS_META: Record<ConnectionDTO['status'], { icon: React.ReactNode; color: string }> = {
  connected: { icon: <CheckCircle2 className="h-5 w-5 text-emerald-500" />, color: 'text-emerald-600' },
  needs_setup: { icon: <AlertCircle className="h-5 w-5 text-amber-500" />, color: 'text-amber-600' },
  disconnected: { icon: <XCircle className="h-5 w-5 text-slate-400" />, color: 'text-slate-500' },
  error: { icon: <AlertCircle className="h-5 w-5 text-red-500" />, color: 'text-red-600' },
};

export default function Checklist() {
  const { me, refresh } = useAuth();
  const [busyType, setBusyType] = useState<string | null>(null);
  const [openForm, setOpenForm] = useState<ConnectionType | null>(null);

  const conns = me?.connections ?? [];

  const test = async (type: string) => {
    setBusyType(type);
    try {
      await api(`/api/connections/${type}/test`, { method: 'POST' });
    } finally {
      setBusyType(null);
      refresh();
    }
  };

  const disconnect = async (type: string) => {
    setBusyType(type);
    try {
      await api('/api/connections/disconnect', { method: 'POST', body: { type } });
    } finally {
      setBusyType(null);
      refresh();
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-bold">Your connections</h1>
      <p className="mt-1 text-slate-500 dark:text-slate-400">
        Each provider is optional and accounts live on your side. GitHub is the only one needed before
        your first prompt. On free (own-key) you’ll also add your AI provider.
      </p>

      <div className="mt-6 space-y-3">
        {conns.map((c) => {
          const meta = STATUS_META[c.status];
          const supportsConnect = c.type === 'ai' || c.type === 'cloudflare';
          return (
            <div key={c.type} className="card flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {meta.icon}
                <div>
                  <div className={`font-medium ${meta.color}`}>{c.label || CONNECTION_LABELS[c.type]}</div>
                  {c.detail && <div className="text-xs text-slate-500">{c.detail}</div>}
                </div>
              </div>
              <div className="flex gap-2">
                {c.testable && c.status !== 'needs_setup' && c.status !== 'disconnected' && (
                  <button className="btn-secondary" disabled={busyType === c.type} onClick={() => test(c.type)}>
                    <TestTube className="h-4 w-4" /> Test
                  </button>
                )}
                {supportsConnect && (
                  <button className="btn-secondary" onClick={() => setOpenForm(openForm === c.type ? null : c.type)}>
                    <Link2 className="h-4 w-4" /> {c.status === 'connected' ? 'Reconnect' : 'Connect'}
                  </button>
                )}
                {c.disconnectable && c.status !== 'needs_setup' && (
                  <button className="btn-secondary" disabled={busyType === c.type} onClick={() => disconnect(c.type)}>
                    Disconnect
                  </button>
                )}
              </div>
              {openForm === c.type && (
                <ConnectForm
                  type={c.type}
                  onDone={async () => {
                    setOpenForm(null);
                    await refresh();
                  }}
                />
              )}
            </div>
          );
        })}
      </div>

      <p className="mt-6 flex items-center gap-2 text-xs text-slate-400">
        <Wrench className="h-4 w-4" /> Cloudflare, Netlify, Render and Supabase connections are asked for
        the first time each is needed, and use your credentials only to deploy to your own accounts.
      </p>
    </div>
  );
}

function ConnectForm({ type, onDone }: { type: ConnectionType; onDone: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (type === 'ai') return <AiForm busy={busy} setBusy={setBusy} onDone={onDone} setError={setError} error={error} />;
  if (type === 'cloudflare')
    return <CloudflareForm busy={busy} setBusy={setBusy} onDone={onDone} setError={setError} error={error} />;
  return <p className="text-sm text-slate-400">This connection is configured by the system when first needed.</p>;
}

function field(key: string, set: { value?: string; setError: (v: string | null) => void }) {
  return key;
}

function AiForm(props: {
  busy: boolean;
  setBusy: (b: boolean) => void;
  onDone: () => Promise<void>;
  error: string | null;
  setError: (v: string | null) => void;
}) {
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('gpt-4o-mini');
  void field;
  return (
    <form className="w-full rounded-lg border border-slate-200 p-4 dark:border-slate-700" onSubmit={async (e) => {
      e.preventDefault();
      props.setBusy(true);
      props.setError(null);
      try {
        await api('/api/connections/ai', { method: 'POST', body: { baseUrl, apiKey, model } });
        await props.onDone();
      } catch (err: any) {
        props.setError(err?.message || 'Failed to save.');
      } finally {
        props.setBusy(false);
      }
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="label">Base URL
          <input className="input mt-1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://…" />
        </label>
        <label className="label">Model
          <input className="input mt-1" value={model} onChange={(e) => setModel(e.target.value)} placeholder="gpt-4o-mini" />
        </label>
      </div>
      <label className="label mt-3">API key
        <input className="input mt-1" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
      </label>
      <p className="mt-2 text-xs text-slate-400">Stored encrypted. Only HTTPS public base URLs are allowed.</p>
      {props.error && <p className="mt-2 text-sm text-red-600">{props.error}</p>}
      <div className="mt-3 flex justify-end">
        <button className="btn-primary" disabled={props.busy || !baseUrl || !apiKey || !model} type="submit">
          Save AI provider
        </button>
      </div>
    </form>
  );
}

function CloudflareForm(props: {
  busy: boolean;
  setBusy: (b: boolean) => void;
  onDone: () => Promise<void>;
  error: string | null;
  setError: (v: string | null) => void;
}) {
  const [accountId, setAccountId] = useState('');
  const [token, setToken] = useState('');
  return (
    <form className="w-full rounded-lg border border-slate-200 p-4 dark:border-slate-700" onSubmit={async (e) => {
      e.preventDefault();
      props.setBusy(true);
      props.setError(null);
      try {
        await api('/api/connections/cloudflare', { method: 'POST', body: { accountId, token } });
        await props.onDone();
      } catch (err: any) {
        props.setError(err?.message || 'Failed to save.');
      } finally {
        props.setBusy(false);
      }
    }}>
      <label className="label">Account ID
        <input className="input mt-1" value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder="your cloudflare account id" />
      </label>
      <label className="label mt-3">API token
        <input className="input mt-1" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-slate-500">
        <li>In Cloudflare, create a token with the <b>Edit Cloudflare Workers</b> template.</li>
        <li>Paste your Account ID (Dashboard → right sidebar → API → Account ID).</li>
        <li>Paste the token. It’s stored encrypted and only used to deploy to your account.</li>
      </ol>
      {props.error && <p className="mt-2 text-sm text-red-600">{props.error}</p>}
      <div className="mt-3 flex justify-end">
        <button className="btn-primary" disabled={props.busy || !accountId || !token} type="submit">Save Cloudflare</button>
      </div>
    </form>
  );
}