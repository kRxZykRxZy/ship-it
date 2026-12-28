/**
 * Plan definitions. This file is the single source of truth for pricing and
 * plan limits. The pricing page is rendered from this file and the server
 * enforces these limits. Keep it dependency-free so both client and server
 * can import it.
 */

export const PLAN_FREE = 'free';
export const PLAN_PRO = 'pro';
export const PLAN_STUDIO = 'studio';

export const CREDITS_PER_PROJECT_PRO = 10;
export const CREDITS_PER_PROJECT_STUDIO = 50;

export const PLATFORM_AI_TOKENS_PRO = 1_500_000;
export const PLATFORM_AI_TOKENS_STUDIO = 5_000_000;

/** How many platform AI tokens a single credit buys (input + output). */
export const TOKENS_PER_CREDIT = 20_000;

export interface Plan {
  id: 'free' | 'pro' | 'studio';
  name: string;
  /** Monthly price. 0 for free. */
  price: number; // USD
  /** Number of projects allowed. null = unlimited by project count. */
  projects: number;
  /** Monthly platform AI credits. null = none (own key only). */
  creditsPerMonth: number | null;
  /** Monthly platform AI tokens (platform billing). null = none. */
  platformTokensPerMonth: number | null;
  /** Whether platform AI (Ship It credits) is available. */
  platformAI: boolean;
  /** Blurb for the pricing page. */
  blurb: string;
}

export const PLANS: Record<Plan['id'], Plan> = {
  [PLAN_FREE]: {
    id: 'free',
    name: 'Free',
    price: 0,
    projects: 1,
    creditsPerMonth: null,
    platformTokensPerMonth: null,
    platformAI: false,
    blurb: '1 project, bring your own AI key.',
  },
  [PLAN_PRO]: {
    id: 'pro',
    name: 'Pro',
    price: 12,
    projects: CREDITS_PER_PROJECT_PRO,
    creditsPerMonth: 75,
    platformTokensPerMonth: PLATFORM_AI_TOKENS_PRO,
    platformAI: true,
    blurb: '10 projects, 75 credits a month of platform AI.',
  },
  [PLAN_STUDIO]: {
    id: 'studio',
    name: 'Studio',
    price: 29,
    projects: CREDITS_PER_PROJECT_STUDIO,
    creditsPerMonth: 250,
    platformTokensPerMonth: PLATFORM_AI_TOKENS_STUDIO,
    platformAI: true,
    blurb: '50 projects, 250 credits a month of platform AI.',
  },
} as const;

export const PLAN_ORDER: Plan['id'][] = ['free', 'pro', 'studio'];

/** Publicly readable plan info (no secrets). Sent to the client. */
export interface PublicPlan {
  id: Plan['id'];
  name: string;
  price: number;
  projects: number;
  creditsPerMonth: number | null;
  platformTokensPerMonth: number | null;
  platformAI: boolean;
  blurb: string;
}

export function publicPlan(p: Plan): PublicPlan {
  return {
    id: p.id,
    name: p.name,
    price: p.price,
    projects: p.projects,
    creditsPerMonth: p.creditsPerMonth,
    platformTokensPerMonth: p.platformTokensPerMonth,
    platformAI: p.platformAI,
    blurb: p.blurb,
  };
}

export function isPlanId(id: string): id is Plan['id'] {
  return id === PLAN_FREE || id === PLAN_PRO || id === PLAN_STUDIO;
}

/**
 * Resolve the effective plan for a user given their membership status.
 * Free/lowest plan is the fallback for all non-granted memberships.
 */
export function resolvePlan(
  membership: { planId?: string | null; active: boolean } | null | undefined,
): Plan {
  const id = membership?.planId;
  if (membership?.active && id && isPlanId(id)) {
    return PLANS[id];
  }
  return PLANS.free;
}