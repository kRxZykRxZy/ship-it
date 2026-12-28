import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, FolderGit2, Trash2 } from 'lucide-react';
import { api } from '../api';

interface Project {
  id: string;
  name: string;
  description: string | null;
  stack: string;
  status: string;
  repo: string | null;
  createdAt: string;
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const d = await api<{ projects: Project[] }>('/api/projects');
      setProjects(d.projects);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      await api('/api/projects', { method: 'POST', body: { name } });
      setName('');
      await load();
    } catch (e: any) {
      setError(e?.message || 'Failed to create project.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Projects</h1>
        <Link to="/connections" className="text-sm text-brand-600 hover:underline dark:text-brand-500">
          Manage connections
        </Link>
      </div>

      <form
        className="card mt-6 flex flex-col gap-3 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <input
          className="input flex-1"
          placeholder="e.g. My todo app"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={creating}
        />
        <button className="btn-primary" disabled={creating || !name.trim()}>
          <Plus className="h-4 w-4" /> New project
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      <div className="mt-6 space-y-3">
        {loading && <p className="text-slate-400">Loading…</p>}
        {!loading && projects.length === 0 && (
          <p className="card text-slate-400">No projects yet. Create your first one, then open the builder.</p>
        )}
        {projects.map((p) => (
          <div key={p.id} className="card flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <FolderGit2 className="h-6 w-6 text-brand-600 dark:text-brand-500" />
              <div>
                <div className="font-semibold">{p.name}</div>
                <div className="text-xs text-slate-400">
                  {p.repo ? p.repo : 'Not on GitHub yet'} · {p.status}
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              <Link to={`/builder/${p.id}`} className="btn-primary">
                Open builder
              </Link>
              <Link to={`/projects/${p.id}`} className="btn-secondary">
                Details
              </Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}