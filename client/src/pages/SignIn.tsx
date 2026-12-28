import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { Mail, Github } from 'lucide-react';

export default function SignIn() {
  const { config, signInMock, signInMagicLink, signInSupabase, user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (user) {
    navigate('/projects', { replace: true });
    return null;
  }

  const act = async (fn: () => Promise<void>, msg: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setNotice(msg);
      navigate('/connections', { replace: true });
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const isSupabase = config?.authProvider === 'supabase';

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-16">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Sign in to {config?.appName ?? 'Ship It'}</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Login only identifies you — it never asks for repo access.
        </p>
      </div>

      <div className="card flex flex-col gap-3">
        {isSupabase ? (
          <>
            <button className="btn-secondary" disabled={busy} onClick={() => act(signInSupabase, 'Signed in with GitHub.')}>
              <Github className="h-4 w-4" /> Continue with GitHub
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" /> or <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
            </div>
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!email.trim()) return;
                act(() => signInMagicLink(email.trim()), 'Check your email for a magic link.');
              }}
            >
              <label className="label" htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
              <button className="btn-primary" disabled={busy || !email.trim()} type="submit">
                <Mail className="h-4 w-4" /> Email magic link
              </button>
            </form>
          </>
        ) : (
          <button
            className="btn-primary"
            disabled={busy}
            onClick={() => act(signInMock, 'Signed in as test user.')}
          >
            Continue as test user
          </button>
        )}
      </div>

      {notice && <p className="text-center text-sm text-emerald-600">{notice}</p>}
      {error && <p className="text-center text-sm text-red-600">{error}</p>}
      <p className="text-center text-xs text-slate-400">
        By continuing you agree that your generated code, deployment and data live on infrastructure you
        own — not ours.
      </p>
    </div>
  );
}