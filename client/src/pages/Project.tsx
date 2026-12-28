import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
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

export default function Project() {
  const { id } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ project: Project }>(`/api/projects/${id}`)
      .then((d) => setProject(d.project))
      .catch((e) => setError(e?.message || 'Failed to load.'));
  }, [id]);

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <p className="text-red-600">{error}</p>
        <Link to="/projects" className="mt-4 inline-block text-sm text-brand-600 hover:underline">
          ← Back to projects
        </Link>
      </div>
    );
  }
  if (!project) return <div className="mx-auto max-w-3xl px-4 py-10 text-slate-400">Loading…</div>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Link to="/projects" className="text-sm text-brand-600 hover:underline dark:text-brand-500">
        ← Back to projects
      </Link>
      <h1 className="mt-2 text-2xl font-bold">{project.name}</h1>
      <p className="mt-1 text-slate-500 dark:text-slate-400">{project.description || 'No description'}</p>

      <div className="card mt-6 grid gap-4 text-sm sm:grid-cols-2">
        <Detail label="Repository" value={project.repo || 'Not connected yet'} />
        <Detail label="Stack" value={project.stack} />
        <Detail label="Status" value={project.status} />
        <Detail label="Created" value={new Date(project.createdAt).toLocaleDateString()} />
      </div>

      <div className="mt-6 flex gap-3">
        <Link to={`/builder/${project.id}`} className="btn-primary">
          Open builder
        </Link>
        <Link to="/connections" className="btn-secondary">
          Connections
        </Link>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-0.5 font-medium">{value}</div>
    </div>
  );
}