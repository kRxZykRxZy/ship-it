/**
 * AI provider interface. OpenAI-compatible bring-your-own-key and Ship It
 * platform AI both go through this. The *credit accounting* lives in shared;
 * this only returns generation results plus a usage breakdown.
 */

import { AiMode } from '../config.js';

export interface AiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ModelUsage {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  /** Ship It's system prompt token count, excluded from credit billing. */
  systemPromptTokens: number;
}

export interface AiGenerateParams {
  systemPrompt?: string;
  messages: AiMessage[];
  /** Rough max output tokens. Providers cap accordingly. */
  maxTokens?: number;
  /** Raw string is easier to hand to a parser; structured schema is done by caller. */
  temperature?: number;
}

export interface AiResult {
  text: string;
  usage: ModelUsage | null;
}

/** Sequence result: the assistant message plus the last assistant usage. */
export interface AiSequenceResult extends AiResult {
  messages: AiMessage[];
}

export interface AiProvider {
  readonly mode: AiMode;
  /**
   * Generate a completion. For a conversation, pass the whole message list and
   * use respond(); this helper both appends the assistant reply and returns it.
   */
  generate(params: AiGenerateParams): Promise<AiResult>;
  /** Convenience: runs generate and returns updated message list plus result. */
  respond(params: AiGenerateParams): Promise<AiSequenceResult>;
}

class MockAiProvider implements AiProvider {
  readonly mode: AiMode = 'mock';

  async generate(params: AiGenerateParams): Promise<AiResult> {
    const last = params.messages[params.messages.length - 1];
    const input = last ? last.content : '';
    const sysLen = params.systemPrompt ? params.systemPrompt.length : 0;
    const text = mockGeneration(input);
    return {
      text,
      usage: {
        inputTokens: input.length,
        cachedInputTokens: 0,
        outputTokens: text.length,
        systemPromptTokens: sysLen,
      },
    };
  }

  async respond(params: AiGenerateParams): Promise<AiSequenceResult> {
    const { text, usage } = await this.generate(params);
    const messages = [...params.messages, { role: 'assistant' as const, content: text }];
    return { text, usage, messages };
  }
}

/** Deterministic mock reply that echoes the user's request and lists intended steps. */
export function mockGeneration(input: string): string {
  return [
    `I'll build that for you. Starting from the template, I'll add a "hello" payload and wire up Supabase auth.`,
    ``,
    `You asked for: ${input.trim().slice(0, 200) || 'a simple app'}`,
    ``,
    `Planned file operations (create):`,
    `- src/components/App.tsx`,
    `- src/supabaseClient.ts`,
    `- index.html`,
  ].join('\n');
}

/** Bring-your-own-key / platform OpenAI-compatible provider. Wired in the AI phase. */
export function createAiProvider(mode: AiMode): AiProvider {
  if (mode === 'mock') return new MockAiProvider();
  // openai_compatible / platform: implemented in the AI + credits phase.
  throw new Error(
    `AI_PROVIDER=${mode} is not wired up yet in this phase. Use AI_PROVIDER=mock, or wait for the AI phase.`,
  );
}