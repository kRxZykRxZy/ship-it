import { useEffect, useState } from 'react';
import { api } from '../api';
import { PublicPlan, PLAN_ORDER, TOKENS_PER_CREDIT } from '@shipit/shared';
import { Check, Info } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useNavigate } from 'react-router-dom';

export default function Pricing() {
  // Deployment-triggered helper for copy; these fields are populated from the
  // exact shared/plans source of truth on the server, returned by /api/plans.
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    api<{ plans: PublicPlan[] }>('/api/plans').then((d) => setPlans(d.plans)).catch(() => {});
  }, []);

  const ordered = PLAN_ORDER.map((id) => plans.find((p) => p.id === id)).filter(Boolean) as PublicPlan[];

  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <div className="text-center">
        <h1 className="text-3xl font-bold">Simple, fair pricing</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-300">
          Free to start with your own AI key. Platform AI is billed in credits on Pro and Studio.
        </p>
      </div>

      <div className="mt-10 grid gap-5 md:grid-cols-3">
        {ordered.length === 0 &&
          PLAN_ORDER.map((id) => (
            <div key={id} className="card h-40 animate-pulse" />
          ))}
        {ordered.map((p) => (
          <div key={p.id} className="card flex flex-col">
            <h3 className="text-lg font-semibold">{p.name}</h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">{p.blurb}</p>
            <div className="mt-4 text-3xl font-bold">
              {p.price === 0 ? '$0' : `$${p.price}`}
              <span className="text-sm font-normal text-slate-400">/month</span>
            </div>
            <ul className="mt-5 space-y-2 text-sm">
              <Feature>{p.projects} project{p.projects === 1 ? '' : 's'}</Feature>
              <Feature>
                {p.platformAI
                  ? `${p.creditsPerMonth} platform AI credits / month`
                  : 'Bring your own AI key only'}
              </Feature>
              {p.platformAI ? (
                <Feature>
                  up to {(p.platformTokensPerMonth! / 1_000_000).toFixed(1)}M platform AI tokens / month
                </Feature>
              ) : (
                <Feature>No locked-in usage</Feature>
              )}
            </ul>
            <div className="mt-6">
              <button
                className={`w-full ${p.id === 'pro' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={async () => {
                  try {
                    await api('/api/billing/checkout', { method: 'POST', body: { planId: p.id } });
                  } catch {
                    /* billing wired in a later phase */
                  }
                  if (!user) navigate('/signin');
                }}
              >
                {p.price === 0 ? 'Start free' : `Upgrade to ${p.name}`}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card mt-10 flex gap-3 text-sm text-slate-600 dark:text-slate-300">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-500" />
        <div>
          <p className="font-medium text-slate-800 dark:text-slate-100">What’s a credit and a cached token?</p>
          <p className="mt-1">
            1 credit = {TOKENS_PER_CREDIT.toLocaleString()} platform AI tokens. We count input and output
            tokens, but exclude <strong>cached input tokens</strong> (tokens served from a prompt cache —
            already paid for in prior turns) and Ship It’s own <strong>system prompt</strong>. So your
            allowance goes further than a raw token count suggests. Credits reset each month and don’t roll
            over.
          </p>
        </div>
      </div>
      <p className="mt-4 text-xs text-slate-400">
        Free and Pro credits exclude cached input tokens and the system prompt wherever they appear:
        pricing, the builder’s balance and billing settings.
      </p>
    </div>
  );
}

function Feature({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
      <span>{children}</span>
    </li>
  );
}