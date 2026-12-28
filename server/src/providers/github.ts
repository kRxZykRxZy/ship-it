/**
 * GitHub provider interface.
 *
 * Uses a GitHub App (not broad OAuth repo scope) with a user access token
 * obtained through the app's OAuth flow. The real implementation comes in the
 * GitHub phase; here we define the contract and a mock that keeps repos in
 * memory.
 */

import { GithubMode } from '../config.js';

export interface FileToWrite {
  path: string;
  content: string;
}

export interface RepoRef {
  owner: string;
  name: string;
}

export interface CommitOptions {
  repo: RepoRef;
  message: string;
  branch?: string;
  /** files create/update. */
  files?: FileToWrite[];
  /** paths to delete. */
  deletes?: string[];
  /** when given, base a new commit/branch off this sha. */
  baseSha?: string;
  createBranch?: string;
}

export interface CommitResult {
  sha: string;
  htmlUrl: string | null;
  commitUrl: string | null;
}

export interface PushStatus {
  commits: CommitResult[];
  branch: string;
  headSha: string | null;
}

export interface GitTreeEntry {
  path: string;
  type: 'blob' | 'tree';
  sha?: string;
  mode?: string;
}

export interface GithubProvider {
  readonly mode: GithubMode;
  /** Create a repo (private by default) and return its ref. */
  ensureRepo(input: {
    owner: string;
    name: string;
    description?: string;
    private?: boolean;
  }): Promise<RepoRef>;
  /** Verify the app/installation can reach a repo; false if only selected repos allowed. */
  canAccess(repo: RepoRef): Promise<boolean>;
  commit(input: CommitOptions): Promise<CommitResult>;
  push(repo: RepoRef, message: string, branch?: string): Promise<PushStatus>;
  /** Create a revert commit (inverse of a prior commit). */
  revert(repo: RepoRef, commitSha: string, branch?: string): Promise<CommitResult>;
  /** List an existing repo's tree. */
  listFiles(repo: RepoRef, path?: string): Promise<GitTreeEntry[]>;
  readFile(repo: RepoRef, path: string): Promise<{ content: string; sha: string }>;
  /** GitHub Actions run logs for a deploy. */
  readRunLogs(repo: RepoRef, runId: number): Promise<string>;
  /** Refresh an expiring user access token. */
  refreshTokenIfNeeded(): Promise<void>;
}

export interface GithubStore {
  repos: Map<string, { files: Record<string, string>; headSha: string }>;
  commitsApplied(repoKey: string, message: string, files: FileToWrite[], deletes: string[]): void;
}

/** In-memory repo store shared by mock provider instances. */
export const mockGithubStore: GithubStore = {
  repos: new Map(),
  commitsApplied(repoKey, message, files, deletes) {
    let repo = this.repos.get(repoKey);
    if (!repo) {
      repo = { files: {}, headSha: 'sha-init' };
      this.repos.set(repoKey, repo);
    }
    for (const f of files) repo.files[f.path] = f.content;
    for (const d of deletes) delete repo.files[d.replace(/^\/+/, '')];
    repo.headSha = `sha-${Math.random().toString(16).slice(2, 10)}`;
  },
};

class MockGithubProvider implements GithubProvider {
  readonly mode: GithubMode = 'mock';
  private store: GithubStore = mockGithubStore;
  private seq = 0;

  async ensureRepo(input: { owner: string; name: string; description?: string; private?: boolean }) {
    const key = `${input.owner}/${input.name}`;
    if (!this.store.repos.has(key)) {
      this.store.repos.set(key, { files: {}, headSha: 'sha-init' });
    }
    return { owner: input.owner.replaceAll(' ', '_'), name: input.name.replaceAll(' ', '_') };
  }
  async canAccess(repo: RepoRef) {
    return this.store.repos.has(`${repo.owner}/${repo.name}`) || true;
  }
  async commit(input: CommitOptions) {
    this.seq += 1;
    this.store.commitsApplied(
      `${input.repo.owner}/${input.repo.name}`,
      input.message,
      input.files ?? [],
      input.deletes ?? [],
    );
    return { sha: `sha-commit-${this.seq}`, htmlUrl: null, commitUrl: null };
  }
  async push(_repo: RepoRef, message: string, _branch?: string) {
    this.seq += 1;
    const sha = `sha-push-${this.seq}`;
    return { commits: [{ sha, htmlUrl: null, commitUrl: null }], branch: _branch ?? 'main', headSha: sha };
  }
  async revert(_repo: RepoRef, _commitSha: string, _branch?: string) {
    this.seq += 1;
    return { sha: `sha-revert-${this.seq}`, htmlUrl: null, commitUrl: null };
  }
  async listFiles(repo: RepoRef, path = '') {
    const r = this.store.repos.get(`${repo.owner}/${repo.name}`);
    if (!r) return [];
    const prefix = path ? `${path.replace(/\/+$/, '')}/` : '';
    return Object.keys(r.files)
      .filter((p) => p.startsWith(prefix))
      .map((p) => ({
        path: p,
        type: 'blob' as const,
        sha: `sha-${p}`,
        mode: '100644',
      }));
  }
  async readFile(repo: RepoRef, path: string) {
    const r = this.store.repos.get(`${repo.owner}/${repo.name}`);
    const content = r?.files[path.replace(/^\/+/, '')] ?? '// file not found in mock';
    return { content, sha: `sha-${path}` };
  }
  async readRunLogs() {
    return 'mock run logs:\n- step deploy: ok\n- finished';
  }
  async refreshTokenIfNeeded() {
    /* no-op in mock */
  }
}

/** GitHub App real provider, wired in the GitHub phase. */
export function createGithubProvider(mode: GithubMode): GithubProvider {
  if (mode === 'mock') return new MockGithubProvider();
  throw new Error(
    `GITHUB_PROVIDER=${mode} is not wired up yet in this phase. Use GITHUB_PROVIDER=mock, or wait for the GitHub phase.`,
  );
}