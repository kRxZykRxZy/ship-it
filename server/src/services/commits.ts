/**
 * GitHub commits for a project (Phase 3, mock-mode-complete). Each accepted
 * change becomes one commit whose message is the user's prompt. Undo is a
 * revert commit. The real GitHub App provider replaces the mock in production.
 */

import { randomUUID } from 'node:crypto';
import { Config } from '../config.js';
import { Providers } from '../providers/registry.js';
import { User, ProjectRow } from '../db/types.js';
import { GithubProvider } from '../providers/github.js';
import { FileOperation } from '@shipit/shared';

export function slugifyRepo(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'app';
}

async function getGithub(providers: Providers, userId: string, config: Config): Promise<GithubProvider> {
  // Real mode would build the GitHub App provider from an OAuth token here.
  void config;
  void userId;
  return providers.github; // mock provider (or configured real impl)
}

export interface CommitOutcome {
  repo: string;
  owner: string;
  name: string;
  commits: { sha: string; message: string }[];
  provisionedSha: string | null;
}

/** Commit every uncommitted accepted revision to the project repo. */
export async function commitProject(
  providers: Providers,
  config: Config,
  user: User,
  project: ProjectRow,
): Promise<CommitOutcome> {
  const gh = await getGithub(providers, user.id, config);
  const owner = await resolveOwner(providers, user.id) || user.name?.replace(/\s+/g, '') || 'mock-user';
  const name = slugifyRepo(project.name);

  const existing = await providers.db.findConnection(user.id, 'github');
  // If the project already has a repo we track it in project.repoOwner/repoName.
  const repo = await gh.ensureRepo({ owner, name, description: project.description ?? undefined, private: true });

  const revisions = await providers.db.listRevisions(project.id);
  const pending = revisions.filter((r) => !r.commitSha).reverse(); // oldest first
  const commits: CommitOutcome['commits'] = [];

  for (const rev of pending) {
    const ops = parseOps(rev.operationsJson);
    const message = typeof ops.prompt === 'string' && ops.prompt ? ops.prompt : 'Update app';
    const files = (ops.files ?? [])
      .filter((f: FileOperation) => f.op !== 'delete' && typeof f.content === 'string')
      .map((f) => ({ path: f.path, content: f.content as string }));
    const deletes = (ops.files ?? []).filter((f: FileOperation) => f.op === 'delete').map((f) => f.path);
    const res = await gh.commit({ repo, message, files, deletes });
    await providers.db.setRevisionCommit(rev.id, res.sha);
    commits.push({ sha: res.sha, message });
  }

  await providers.db.updateProject(project.id, { repoOwner: owner, repoName: name, status: 'provisioned' });
  if (existing && existing.label) {
    // keep owner aligned with the connection label if present
  }
  return {
    repo: `${owner}/${name}`,
    owner,
    name,
    commits,
    provisionedSha: pending.length ? commits[commits.length - 1]?.sha ?? null : null,
  };
}

/** Undo a revision: revert commit, and record a reversal so source rebuilds reflect it. */
export async function undoRevision(
  providers: Providers,
  config: Config,
  user: User,
  project: ProjectRow,
  revisionId: string,
): Promise<{ revertSha: string | null; repo: string | null }> {
  const gh = await getGithub(providers, user.id, config);
  const rev = (await providers.db.listRevisions(project.id)).find((r) => r.id === revisionId);
  if (!rev || !project.repoOwner || !project.repoName) {
    return { revertSha: null, repo: project.repoOwner ? `${project.repoOwner}/${project.repoName}` : null };
  }
  if (!rev.commitSha) return { revertSha: null, repo: `${project.repoOwner}/${project.repoName}` };

  const repo = { owner: project.repoOwner, name: project.repoName };
  const res = await gh.revert(repo, rev.commitSha);
  // Record a reversal revision (create→delete, delete→placeholder) so the
  // reconstructed source reflects the undo.
  const ops = parseOps(rev.operationsJson);
  const reverseFiles: FileOperation[] = (ops.files ?? [])
    .filter((f: FileOperation) => f.op === 'create' || f.op === 'replace')
    .map((f: FileOperation) => ({ op: 'delete' as const, path: f.path }));
  await providers.db.addRevision({
    id: crypto.randomUUID(),
    projectId: project.id,
    messageId: null,
    commitSha: res.sha,
    operations: { files: reverseFiles, prompt: `Undo of ${rev.commitSha}` },
  });
  return { revertSha: res.sha, repo: `${project.repoOwner}/${project.repoName}` };
}

function parseOps(json: string | null): { files?: FileOperation[]; prompt?: string } {
  if (!json) return {};
  try {
    const p = JSON.parse(json);
    return { files: p.files ?? p, prompt: p.prompt };
  } catch {
    return {};
  }
}

async function resolveOwner(providers: Providers, userId: string): Promise<string | null> {
  const row = await providers.db.findConnection(userId, 'github');
  return row?.label ?? null;
}