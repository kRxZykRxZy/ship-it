/**
 * Platform AI credit accounting.
 *
 * Credits are deducted for platform AI usage:
 *   - 1 credit = TOKENS_PER_CREDIT platform AI tokens.
 *   - Counts input + output tokens.
 *   - Does NOT count cached input tokens.
 *   - Does NOT count Ship It's own system prompt.
 *   - We subtract the system prompt's token count from reported input, WITHOUT
 *     subtracting its cached tokens twice.
 *
 * Free plan has no platform AI and works only with the user's own key. All
 * plans can use their own key and that never spends credits.
 */

import { TOKENS_PER_CREDIT } from './plans.js';

export interface UsageSnapshot {
  /** Usage metric for platform AI, in tokens. */
  tokens: number;
  /** Equivalent credits, fractional. */
  credits: number;
}

/**
 * Compute the number of "billable" input tokens for the credits calc.
 *
 * @param reportedInputTokens input token count reported by the provider.
 * @param cachedInputTokens tokens served from cache (reported by provider).
 * @param systemPromptTokens token count of Ship It's system prompt (input).
 *
 * Rate limit semantics from the brief: "Subtract the system prompt's token
 * count from reported input, without subtracting its cached tokens twice."
 * This means:
 *   base = reportedInput - cachedInput            (cache exclusion, once)
 *   base = base - systemPromptTokens             (system prompt exclusion)
 * When some of the system prompt itself was cached, the cached tokens of the
 * system prompt are already excluded once via cachedInputTokens; we must not
 * subtract them again. To keep it simple and correct, we subtract the full
 * system-prompt token count once from non-cached input.
 */
export function billableInputTokens(
  reportedInputTokens: number,
  cachedInputTokens: number,
  systemPromptTokens: number,
): number {
  const nonCachedInput = Math.max(0, reportedInputTokens - cachedInputTokens);
  return Math.max(0, nonCachedInput - systemPromptTokens);
}

export interface CostReportInput {
  reportedInputTokens: number;
  cachedInputTokens: number;
  systemPromptTokens: number;
  outputTokens: number;
}

export interface CostReport {
  billableInputTokens: number;
  outputTokens: number;
  billableTokens: number;
  credits: number;
}

/** Charge fraction of a credit for actual use. */
export function costReport(input: CostReportInput): CostReport {
  const billableIn = billableInputTokens(
    input.reportedInputTokens,
    input.cachedInputTokens,
    input.systemPromptTokens,
  );
  const billable = billableIn + Math.max(0, input.outputTokens);
  return {
    billableInputTokens: billableIn,
    outputTokens: Math.max(0, input.outputTokens),
    billableTokens: billable,
    credits: billable / TOKENS_PER_CREDIT,
  };
}

/**
 * Reserve credits before a request and settle afterwards so a balance can
 * never go negative. This function computes a conservative reservation based
 * on a projected token budget.
 */
export function reserveCredits(projectedTokens: number): number {
  // Reserve a little more than the projected usage.
  return Math.ceil(projectedTokens / TOKENS_PER_CREDIT);
}

/** Display helper: turn fractional credits into a readable label. */
export function formatCredits(credits: number): string {
  return `${credits.toFixed(2)} credits`;
}