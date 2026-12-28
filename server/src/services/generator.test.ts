import { describe, it, expect, vi } from 'vitest';
import { parseFileEdit } from '../lib/fileops-schema.js';
import { generateEdit, resolveAi } from './generator.js';
import { AiProvider } from '../providers/ai.js';

describe('parseFileEdit', () => {
  it('parses a bare JSON object', () => {
    const r = parseFileEdit('{"files":[],"dependencies":[],"summary":"ok"}');
    expect(r.ok).toBe(true);
  });
  it('parses JSON inside a markdown fence', () => {
    const body = '{"files":[{"op":"create","path":"src/a.ts","content":"x"}],"dependencies":[]}';
    const r = parseFileEdit('```json\n' + body + '\n```');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.edit.files[0].path).toBe('src/a.ts');
  });
  it('falls back to the trailing JSON object in a prose reply', () => {
    const body = 'Here you go {"files":[],"dependencies":[],"summary":"done"} thanks!';
    const r = parseFileEdit(body);
    expect(r.ok).toBe(true);
  });
  it('rejects non-JSON', () => {
    expect(parseFileEdit('i am not json').ok).toBe(false);
  });
});

function provider(responder: () => Promise<{ text: string }>): ResolvedAi_ {
  return {
    provider: {
      mode: 'openai_compatible',
      async generate() {
        return { text: '', usage: null };
      },
      async respond() {
        return { text: (await responder()).text, usage: null, messages: [] };
      },
    } as unknown as AiProvider,
    kind: 'mock',
    model: null,
  };
}
type ResolvedAi_ = { provider: AiProvider; kind: 'mock' | 'own' | 'platform'; model: string | null };

describe('generateEdit retry loop', () => {
  it('returns valid ops on first attempt', async () => {
    const good = JSON.stringify({
      files: [{ op: 'create', path: 'src/hello.ts', content: 'export const x = 1;' }],
      dependencies: [],
      summary: 'added hello',
    });
    const res = await generateEdit({} as any, provider(() => Promise.resolve({ text: good })), 'build', []);
    expect(res.ok).toBe(true);
    expect(res.files).toHaveLength(1);
    expect(res.retries).toBe(0);
  });

  it('feeds validation errors back and self-heals before giving up', async () => {
    let calls = 0;
    const responder = () => {
      calls += 1;
      if (calls === 1) {
        // First reply writes a forbidden path.
        return Promise.resolve({ text: JSON.stringify({ files: [{ op: 'create', path: 'package.json', content: 'x' }], dependencies: [] }) });
      }
      return Promise.resolve({
        text: JSON.stringify({
          files: [{ op: 'create', path: 'src/fixed.ts', content: 'ok' }],
          dependencies: [],
          summary: 'fixed',
        }),
      });
    };
    const res = await generateEdit({} as any, provider(responder), 'build', []);
    expect(res.ok).toBe(true);
    expect(res.retries).toBe(1);
    expect(res.files[0].path).toBe('src/fixed.ts');
  });

  it('throws after exhausting retries', async () => {
    const bad = () => Promise.resolve({ text: 'not json' });
    await expect(generateEdit({} as any, provider(bad), 'build', [])).rejects.toThrow(/after \d+ attempts/);
  });
});

describe('resolveAi', () => {
  it('uses mock with no keys', async () => {
    const config = { aiProvider: 'mock' } as any;
    const providers = { db: { findConnection: async () => null, getSubscription: async () => null } };
    const ai = await resolveAi(config, providers as any, 'u1');
    expect(ai.kind).toBe('mock');
  });
  it('is mocktable/config-guarded for real providers without keys', async () => {
    const config = { aiProvider: 'openai_compatible', platformAiEnabled: false } as any;
    const providers = { db: { findConnection: async () => null, getSubscription: async () => null } };
    await expect(resolveAi(config, providers as any, 'u1')).rejects.toThrow();
  });
});