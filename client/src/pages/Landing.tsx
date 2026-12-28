import { Link } from 'react-router-dom';
import { Github, Cloud, Database, GitBranch, Server, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/auth';

const own = [
  {
    icon: <Github className="h-5 w-5" />,
    title: 'Code in your GitHub',
    body: 'Every change is a commit to a repo you own, private by default. Undo is a revert commit. No hidden forks.',
  },
  {
    icon: <Cloud className="h-5 w-5" />,
    title: 'Hosted on your Cloudflare',
    body: 'Deploys run on your Cloudflare (or Netlify, or Render) account. Every push to main deploys, logs included.',
  },
  {
    icon: <Database className="h-5 w-5" />,
    title: 'Data in your Supabase',
    body: 'The generated app points at your Supabase project. Row level security is on, and we verify it before publishing.',
  },
  {
    icon: <ShieldCheck className="h-5 w-5" />,
    title: 'No lock-in, ever',
    body: 'No Ship It SDK, proxy, hosted database or tracking script. Delete your account and it all keeps running.',
  },
];

export default function Landing() {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-6xl px-4">
      <section className="flex flex-col items-center gap-6 py-20 text-center">
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          Your app runs on{' '}
          <span className="text-brand-600 dark:text-brand-500">your own infrastructure</span> from the
          first prompt.
        </h1>
        <p className="max-w-2xl text-lg text-slate-600 dark:text-slate-300">
          Describe an app, watch it run live, and walk away with the code in your GitHub repo, hosted
          on your Cloudflare account, with data in your own Supabase project.
        </p>
        <div className="flex gap-3">
          {user ? (
            <Link to="/projects" className="btn-primary !px-6 !py-3 !text-base">
              Open your projects
            </Link>
          ) : (
            <Link to="/signin" className="btn-primary !px-6 !py-3 !text-base">
              Start building
            </Link>
          )}
          <Link to="/pricing" className="btn-secondary !px-6 !py-3 !text-base">
            See pricing
          </Link>
        </div>
      </section>

      <section className="grid gap-4 pb-20 sm:grid-cols-2 lg:grid-cols-4">
        {own.map((o) => (
          <div key={o.title} className="card">
            <div className="mb-3 text-brand-600 dark:text-brand-500">{o.icon}</div>
            <h3 className="font-semibold">{o.title}</h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{o.body}</p>
          </div>
        ))}
      </section>

      <section className="card mb-20 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <GitBranch className="mt-1 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-500" />
          <div>
            <h3 className="font-semibold">If Ship It disappears, your app doesn’t.</h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Generated apps have no Ship It dependency. Edit and deploy them yourself at any time.
            </p>
          </div>
        </div>
        <Server className="h-8 w-8 text-slate-300 dark:text-slate-700" />
      </section>
    </div>
  );
}