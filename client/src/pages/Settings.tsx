import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { api } from '../api';
import { CONNECTION_LABELS, ConnectionType, CONN_TYPES } from '@shipit/shared';

export default function Settings() {
  const { me, refresh, user } = useAuth();
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const conns = new Map((me?.connections ?? []).map((c) => [c.type, c]));

  const del = async () => {
    setDeleting(true);
    setErr(null);
    try {
      await api('/api/account', { method: 'DELETE' });
      navigate('/');
    } catch (e: any) {
      setErr(e?.message || 'Failed to delete account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <h1 className="text-2xl font-bold">Settings</h1>

      <section className="card">
        <h2 className="font-semibold">Account</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {user?.email || 'No email'} · plan: {user?.planId}
        </p>
      </section>

      <section className="card">
        <h2 className="font-semibold">Connections</h2>
        <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {CONN_TYPES.map((t: ConnectionType) => {
            const c = conns.get(t);
            return (
              <div key={t} className="flex items-center justify-between py-2 text-sm">
                <span>{CONNECTION_LABELS[t]}</span>
                <span className={c?.status === 'connected' ? 'text-emerald-600' : 'text-slate-400'}>
                  {c?.status === 'connected' ? 'Connected' : 'Not connected'}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2 className="font-semibold">AI key</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Bring your own OpenAI-compatible key on any plan — it never spends credits. Manage it in your connections.
        </p>
      </section>

      <section className="card">
        <h2 className="font-semibold">Billing</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Plans and Whop-powered billing arrive in a later phase. Credits reset monthly and don’t roll over.
        </p>
      </section>

      <section className="card border-red-200 dark:border-red-900">
        <h2 className="font-semibold text-red-600">Danger zone</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Deleting your account removes our data and revokes stored tokens. Your GitHub repos, deployed sites
          and Supabase databases stay untouched and keep running.
        </p>
        {!confirmDelete ? (
          <button className="btn-danger mt-3" onClick={() => setConfirmDelete(true)}>
            Delete account
          </button>
        ) : (
          <div className="mt-3 flex items-center gap-3">
            <button className="btn-danger" disabled={deleting} onClick={del}>
              {deleting ? 'Deleting…' : 'Confirm delete'}
            </button>
            <button className="btn-secondary" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
          </div>
        )}
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
      </section>
    </div>
  );
}