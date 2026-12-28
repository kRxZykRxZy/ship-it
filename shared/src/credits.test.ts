import { describe, expect, it } from 'vitest';
import {
  billableInputTokens,
  costReport,
  reserveCredits,
  formatCredits,
} from './credits.js';
import { TOKENS_PER_CREDIT } from './plans.js';

describe('credit accounting', () => {
  it('excludes cached input and the system prompt exactly once', () => {
    const inTokens = billableInputTokens(10_000, 4_000, 500);
    // nonCached = 6000, minus system prompt 500 = 5500
    expect(inTokens).toBe(5_500);
  });

  it('never returns negative', () => {
    expect(billableInputTokens(10, 100, 500)).toBe(0);
  });

  it('computes a fractional credit cost from billable tokens', () => {
    const report = costReport({
      reportedInputTokens: 10_000,
      cachedInputTokens: 4_000,
      systemPromptTokens: 500,
      outputTokens: 2_000,
    });
    // billableIn 5500 + output 2000 = 7500 tokens
    expect(report.billableTokens).toBe(7_500);
    expect(report.credits).toBe(7_500 / TOKENS_PER_CREDIT);
    expect(report.credits).toBeCloseTo(0.375, 5);
  });

  it('reserves whole credits rounded up', () => {
    expect(reserveCredits(TOKENS_PER_CREDIT * 2 + 1)).toBe(3);
    expect(reserveCredits(0)).toBe(0);
  });

  it('formats credits for display', () => {
    expect(formatCredits(1.5)).toBe('1.50 credits');
  });
});