import { describe, it, expect } from 'vitest';
import {
  validateFileOperations,
  validateDependencies,
  validateEdit,
  normalizeRepoPath,
  isForbiddenRepoPath,
} from './files.js';

describe('file operation allowlist', () => {
  it('allows create/replace/delete inside src/, public/, index.html, supabase/migrations/', () => {
    const res = validateFileOperations([
      { op: 'create', path: 'src/components/App.tsx', content: 'export {}' },
      { op: 'replace', path: 'src/main.tsx', content: 'import React' },
      { op: 'create', path: 'public/logo.svg', content: '<svg/>' },
      { op: 'delete', path: 'src/oops.ts' },
      { op: 'create', path: 'index.html', content: '<html/>' },
      { op: 'create', path: 'supabase/migrations/0002_add.sql', content: '-- sql' },
    ]);
    expect(res.ok).toBe(true);
    expect(res.files).toHaveLength(6);
  });

  it('rejects forbidden paths (workflows, deploy config, vite config, package scripts)', () => {
    const res = validateFileOperations([
      { op: 'create', path: '.github/workflows/deploy.yml', content: 'x' },
      { op: 'create', path: 'netlify.toml', content: 'x' },
      { op: 'create', path: 'vite.config.ts', content: 'x' },
      { op: 'create', path: 'package.json', content: 'x' },
    ]);
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBe(4);
    for (const p of ['.github/workflows/deploy.yml', 'netlify.toml', 'vite.config.ts', 'package.json']) {
      expect(isForbiddenRepoPath(p)).toBe(true);
    }
  });

  it('rejects paths outside the write area', () => {
    const res = validateFileOperations([
      { op: 'create', path: 'README.md', content: 'x' },
      { op: 'delete', path: '../outside.ts' },
      { op: 'replace', path: 'config/secret.json', content: '{}' },
    ]);
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThan(0);
  });

  it('rejects ops without content and unknown ops', () => {
    const res = validateFileOperations([
      { op: 'create', path: 'src/a.ts' } as any,
      { op: 'nuke', path: 'src/b.ts' } as any,
    ]);
    expect(res.ok).toBe(false);
  });

  it('normalizes leading slashes, backslashes and ..', () => {
    expect(normalizeRepoPath('/src/App.tsx')).toBe('src/App.tsx');
    expect(normalizeRepoPath('\\src\\App.tsx')).toBe('src/App.tsx');
    expect(normalizeRepoPath('src/../public/x')).toBe('public/x');
  });
});

describe('dependency allowlist', () => {
  it('adds only allowlisted packages at their pinned version', () => {
    const res = validateDependencies([
      { name: '@supabase/supabase-js', version: '2.44.4' },
      { name: 'zod', version: '3.23.8' },
    ]);
    expect(res.ok).toBe(true);
  });

  it('rejects unlisted packages and non-pinned versions', () => {
    const res = validateDependencies([
      { name: 'some-evil-pkg', version: '9.9.9' },
      { name: 'zod', version: '999.0.0' },
    ]);
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBe(2);
  });

  it('validateEdit combines file and dependency errors', () => {
    const res = validateEdit(
      [{ op: 'create', path: 'src/a.ts', content: '' }],
      [{ name: 'nope', version: '1.0.0' }],
    );
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes('allowlist'))).toBe(true);
  });
});