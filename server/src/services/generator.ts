/**
 * Prompt → app generation. Turns a user prompt into a validated set of file
 * operations, enforcing the write and dependency allowlists. Runs whether the
 * AI is mock or a real OpenAI-compatible provider.
 */

import { Config } from '../config.js';
import { Providers } from '../providers/registry.js';
import { AiProvider, createAiProvider } from '../providers/ai.js';
import { FileEditResult, validateEdit, FileOperation } from '@shipit/shared';
import { parseFileEdit, FileEdit } from '../lib/fileops-schema.js';
import { decrypt } from '../lib/crypto.js';
import { MAX_RETRY_SEND_TO_MODEL } from '@shipit/shared';

export interface ResolvedAi {
  provider: AiProvider;
  kind: 'mock' | 'own' | 'platform';
  model: string | null;
}

export interface GenerateOutcome extends FileEditResult {
  summary: string;
  retries: number;
}

const SYSTEM_PROMPT = `You are the build engine for Ship It. Produce a valid JSON object with two keys:
"files": an array of file operations, each { "op": "create"|"replace"|"delete", "path": string, "content": string } (content omitted for delete).
"dependencies": an array of { "name": string, "version": string } to ADD (exact pinned versions only).
"summary": a one-sentence summary of what you built.
RULES:
- You may ONLY write under src/, public/, index.html and supabase/migrations/.
- NEVER touch .github, netlify.toml, render.yaml, wrangler.*, vite.config.*, package.json, package-lock.json or any deploy/workflow config.
- Only add dependencies from this allowlist (exact versions): @supabase/supabase-js@2.44.4, @supabase/ssr@0.5.1, react@18.3.1, react-dom@18.3.1, react-router-dom@6.26.2, zod@3.23.8, clsx@2.1.1, nanoid@5.0.7, date-fns@3.6.0.
- Use valid TypeScript/JSX. The app already has supabase auth wired (src/supabaseClient.ts).
- Return ONLY the JSON object. No markdown, no commentary outside JSON.`;

/**
 * Deterministically pick which AI backend to use for a build request.
 * A user's own key NEVER spends credits; platform AI is only used on paying
 * plans when platform AI is enabled.
 */
export async function resolveAi(
  config: Config,
  providers: Providers,
  userId: string,
): Promise<ResolvedAi> {
  // Mocks need no keys and are always available in mock mode.
  if (config.aiProvider === 'mock') {
    return { provider: createAiProvider('mock'), kind: 'mock', model: null };
  }
  // User's own key first.
  const row = await providers.db.findConnection(userId, 'ai');
  if (row?.encryptedToken) {
    try {
      const creds = JSON.parse(decrypt(config.encryptionKey, row.encryptedToken)) as {
        baseUrl: string;
        apiKey: string;
        model: string;
      };
      return { provider: createAiProvider('openai_compatible', creds), kind: 'own', model: creds.model };
    } catch {
      /* fall through to platform */
    }
  }
  // Ship It platform AI (credits) on paying plans with it enabled.
  if (config.platformAiEnabled && config.platformAiBaseUrl && config.platformAiApiKey && config.platformAiModel) {
    const sub = await providers.db.getSubscription(userId);
    const planId = sub?.planId ?? 'free';
    if (planId === 'pro' || planId === 'studio') {
      return {
        provider: createAiProvider('openai_compatible', {
          baseUrl: config.platformAiBaseUrl,
          apiKey: config.platformAiApiKey,
          model: config.platformAiModel,
        }),
        kind: 'platform',
        model: config.platformAiModel,
      };
    }
  }
  throw new Error('No AI configured. Connect an OpenAI-compatible API key in Connections.');
}

/** Run generation with parsing + allowlist validation and a self-heal retry loop. */
export async function generateEdit(
  providers: Providers,
  ai: ResolvedAi,
  prompt: string,
  history: { role: 'user' | 'assistant'; content: string }[],
): Promise<GenerateOutcome> {
  const messages: { role: 'user' | 'assistant'; content: string }[] = [
    { role: 'user', content: `Build this feature/app:\n${prompt}` },
  ];
  for (const h of history.slice(-8)) messages.push(h);

  let attempts = 0;
  let lastError: string | null = null;
  while (attempts <= MAX_RETRY_SEND_TO_MODEL) {
    attempts += 1;
    const workMessages = [...messages];
    if (lastError) {
      workMessages.push({ role: 'user', content: `Your previous edit was rejected. Fix these problems and return a new JSON edit (same structure):\n${lastError}` });
    }
    const res = await ai.provider.respond({ systemPrompt: SYSTEM_PROMPT, messages: workMessages });
    const parsed = parseFileEdit(res.text);
    if (!parsed.ok) {
      lastError = `Parse error: ${parsed.error}`;
      continue;
    }
    const validated = validateEdit(parsed.edit.files as FileOperation[], parsed.edit.dependencies);
    if (!validated.ok) {
      lastError = `Validation errors:\n${validated.errors.join('\n')}`;
      continue;
    }
    return { ...validated, summary: parsed.edit.summary ?? 'Done.', retries: attempts - 1 };
  }
  throw new Error(`Could not produce a valid edit after ${MAX_RETRY_SEND_TO_MODEL + 1} attempts. Last error: ${lastError}`);
}