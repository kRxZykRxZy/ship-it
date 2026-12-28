/**
 * Billing provider interface. Placeholder pricing/limits live in shared/plans.
 * The real provider is Whop; mock mode has a fake checkout whose Pay/Fail/Cancel
 * buttons send signed events through the same webhook handler.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { BillingMode } from '../config.js';

export type MembershipAccess = 'granted' | 'denied';

export interface MembershipInput {
  id: string;
  planId: string;
  status: string;
  userId?: string | null;
  currentPeriodEnd?: string | null;
}

export interface ParsedWebhook {
  eventId: string;
  type: string;
  membership: MembershipInput | null;
  /** true if a repeat/duplicate that should be skipped. */
  duplicate: boolean;
}

export interface CheckoutResult {
  purchaseUrl: string;
  membershipId: string;
}

export interface BillingProvider {
  readonly mode: BillingMode;
  /** Create a checkout/configuration for an upgrade; never hardcode URLs. */
  createCheckout(userId: string, planId: string): Promise<CheckoutResult>;
  cancel(membershipId: string, cancelAtPeriodEnd: boolean): Promise<void>;
  getManageUrl(membershipId: string): Promise<string | null>;
  /** Verify signature on raw body, dedupe by webhook-id, parse the event. */
  verifyAndParse(rawBody: string, headers: Record<string, string | undefined>): Promise<ParsedWebhook>;
  /** Map a whop membership status to access. */
  accessFromStatus(status: string): MembershipAccess;
}

/** Whop-style status mapping: trialing/active granted; canceled/expired denied; past_due grace. */
export function nyMemberAccess(status: string, now = Date.now(), currentPeriodEnd?: string | null): MembershipAccess {
  switch (status) {
    case 'trialing':
    case 'active':
      // If a period end is set and expired, deny.
      if (currentPeriodEnd && Date.parse(currentPeriodEnd) < now) return 'denied';
      return 'granted';
    case 'past_due':
      // 3 days grace.
      if (currentPeriodEnd && Date.parse(currentPeriodEnd) + 3 * 24 * 60 * 60 * 1000 < now) {
        return 'denied';
      }
      return 'granted';
    default:
      return 'denied';
  }
}

const MOCK_WEBHOOK_SECRET = 'mock-whop-secret';

interface MockCheckout {
  userId: string;
  planId: string;
  membershipId: string;
}

function buildMockSignature(body: string, secret: string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

function verifyMockSignature(body: string, signature: string | undefined, secret: string): boolean {
  if (!signature) return false;
  const expected = buildMockSignature(body, secret);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Mock billing: checkout returns an internal page; buttons simulate webhook events. */
class MockBillingProvider implements BillingProvider {
  readonly mode: BillingMode = 'mock';
  private checkouts = new Map<string, MockCheckout>();

  async createCheckout(userId: string, planId: string): Promise<CheckoutResult> {
    const membershipId = `mock-membership-${Math.random().toString(16).slice(2, 8)}`;
    this.checkouts.set(membershipId, { userId, planId, membershipId });
    const q = new URLSearchParams({ membershipId, planId, userId });
    return { purchaseUrl: `/api/billing/mock-checkout?${q.toString()}`, membershipId };
  }
  async cancel() {
    /* no-op */
  }
  async getManageUrl(membershipId: string) {
    return `/api/billing/mock-checkout?membershipId=${membershipId}&manage=1`;
  }

  /** Encode a mock event into a signed raw body + headers (used by the fake checkout). */
  encodeEvent(type: string, membership: { id: string; planId: string; status: string; userId: string; currentPeriodEnd?: string }) {
    const payload = {
      data: {
        id: membership.id,
        plan_id: membership.planId,
        status: membership.status,
        user_id: membership.userId,
        current_period_end: membership.currentPeriodEnd ?? null,
      },
    };
    const body = JSON.stringify(payload);
    return {
      body,
      signature: buildMockSignature(body, MOCK_WEBHOOK_SECRET),
      eventId: `mock-w-event-${membership.id}-${type}`,
    };
  }

  async verifyAndParse(
    rawBody: string,
    headers: Record<string, string | undefined>,
  ): Promise<ParsedWebhook> {
    const eventId = headers['x-whop-webhook-id'] ?? 'unknown';
    const signature = headers['x-whop-signature'] ?? headers['whop-signature'];
    const ok = verifyMockSignature(rawBody, signature, MOCK_WEBHOOK_SECRET);
    if (!ok) throw new Error('invalid webhook signature');
    let data: any;
    try {
      data = JSON.parse(rawBody).data;
    } catch {
      throw new Error('invalid webhook body');
    }
    const type = headers['x-whop-event-type'] ?? 'membership.updated';
    return {
      eventId,
      type,
      duplicate: false,
      membership: {
        id: data.id,
        planId: data.plan_id ?? 'free',
        status: data.status ?? 'active',
        userId: data.user_id ?? null,
        currentPeriodEnd: data.current_period_end ?? null,
      },
    };
  }
  accessFromStatus(status: string): MembershipAccess {
    return nyMemberAccess(status);
  }
}

export function createBillingProvider(mode: BillingMode): BillingProvider {
  if (mode === 'mock') return new MockBillingProvider();
  // Whop real provider implemented in the billing phase.
  throw new Error(
    `BILLING_PROVIDER=${mode} is not wired up yet in this phase. Use mock, or wait for the billing phase.`,
  );
}