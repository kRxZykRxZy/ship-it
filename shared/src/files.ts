/**
 * Structured file operations that the model returns for a generated app.
 * Enforced by the write allowlist and the pinned-version dependency allowlist.
 * Kept dependency-free so both client tests and server Zod schema can build on it.
 */

export type FileOpKind = 'create' | 'replace' | 'delete';

export interface FileOperation {
  op: FileOpKind;
  path: string;
  content?: string;
}

export interface DependencyEdit {
  /** add a dependency: `{ name, version }`. Removals are `{ name }` w/o version. */
  name: string;
  version?: string;
}

export interface FileEditResult {
  ok: boolean;
  files: FileOperation[];
  dependencies: DependencyEdit[];
  errors: string[];
}

import {
  isAllowedAppPath,
  allowedDependencyVersion,
  FORBIDDEN_APP_PATHS,
} from './constants.js';

/** Normalise a repo path: strip leading slashes and backslashes, resolve `.`. */
export function normalizeRepoPath(path: string): string {
  const cleaned = path.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts: string[] = [];
  for (const seg of cleaned.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
      continue;
    }
    parts.push(seg);
  }
  return parts.join('/');
}

/** A path is prohibited if it runs near deploy credentials or build config. */
export function isForbiddenRepoPath(path: string): boolean {
  const n = normalizeRepoPath(path);
  return FORBIDDEN_APP_PATHS.some((p) => p === n || n.startsWith(p + '/'));
}

/**
 * Validate and clean a set of file operations against the write allowlist.
 * Returns the sanitised ops plus any errors. Only src/, public/, index.html and
 * supabase/migrations/ may be written. Deletes are only allowed inside those
 * allowed directories.
 */
export function validateFileOperations(ops: FileOperation[]): {
  ok: boolean;
  files: FileOperation[];
  errors: string[];
} {
  const files: FileOperation[] = [];
  const errors: string[] = [];

  for (const op of ops) {
    const path = normalizeRepoPath(op.path);
    if (!path) {
      errors.push('file operation has an empty path');
      continue;
    }
    if (isForbiddenRepoPath(path)) {
      errors.push(`forbidden path "${path}" (workflows, deploy config, vite config and package scripts are locked)`);
      continue;
    }
    if (!isAllowedAppPath(path)) {
      errors.push(`path "${path}" is outside the allowed write area (src/, public/, index.html, supabase/migrations/)`);
      continue;
    }
    if (op.op === 'create' || op.op === 'replace') {
      if (typeof op.content !== 'string') {
        errors.push(`operation "${op.op}" for "${path}" requires string content`);
        continue;
      }
      files.push({ op: op.op, path, content: op.content });
    } else if (op.op === 'delete') {
      files.push({ op: op.op, path });
    } else {
      errors.push(`unknown operation "${(op as any).op}" for "${path}"`);
    }
  }

  return { ok: errors.length === 0, files, errors };
}

/**
 * Validate dependency additions against the pinned allowlist. Only allowlisted
 * packages may be added, and only at their allowlisted (exact) version.
 */
export function validateDependencies(deps: DependencyEdit[]): {
  ok: boolean;
  deps: DependencyEdit[];
  errors: string[];
} {
  const out: DependencyEdit[] = [];
  const errors: string[] = [];
  for (const d of deps) {
    const pinned = allowedDependencyVersion(d.name);
    if (d.version === undefined) {
      // A removal request without a version: only meaningful for installed deps.
      out.push({ name: d.name });
      continue;
    }
    if (pinned === null) {
      errors.push(`dependency "${d.name}" is not on the allowlist`);
      continue;
    }
    if (d.version !== pinned) {
      errors.push(`dependency "${d.name}" must use the pinned version ${pinned} (got ${d.version})`);
      continue;
    }
    out.push({ name: d.name, version: pinned });
  }
  return { ok: errors.length === 0, deps: out, errors };
}

/** Convenience: validate both files and dependencies in one pass. */
export function validateEdit(
  files: FileOperation[],
  deps: DependencyEdit[] = [],
): FileEditResult {
  const f = validateFileOperations(files);
  const d = validateDependencies(deps);
  const errors = [...f.errors, ...d.errors];
  return { ok: errors.length === 0, files: f.files, dependencies: d.deps, errors };
}