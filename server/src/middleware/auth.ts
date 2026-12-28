/** Auth + CSRF + rate-limit middleware and error serialization. */

import { Context, Next } from 'hono';
import { getCookie, deleteCookie } from 'hono/cookie';
import { Config } from '../config.js';
import { Database, User } from '../db/types.js';
import { ApiError, ErrorCode as ShipItErrorCode } from '@shipit/shared';
import { SESSION_COOKIE, verifySession } from '../lib/session.js';
import { RateLimiter } from './ratelimit.js';
import type { Providers } from '../providers/registry.js';

export type AppEnv = {
  Variables: {
    config: Config;
    db: Database;
    user: User | null;
    providers: Providers;
  };
};

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function apiError(code: ShipItErrorCode, message: string, details?: unknown): ApiError {
  return { error: { code, message, ...(details !== undefined ? { details } : {}) } };
}

export function sendError(c: Context<AppEnv>, status: number, body: ApiError) {
  return c.json(body, status as any);
}

export const rateLimiters = {
  auth: new RateLimiter({ windowMs: 60_000, max: 20 }),
  api: new RateLimiter({ windowMs: 60_000, max: 300 }),
};

/** Attach config, db, and current user to every request. */
export async function identityMiddleware(c: Context<AppEnv>, next: Next) {
  const cfg = c.get('config');
  const token = getCookie(c, SESSION_COOKIE);
  let user: User | null = null;
  if (cfg && token) {
    const claims = await verifySession(cfg, token);
    if (claims) {
      user = await c.get('db').findUserById(claims.sub);
    }
  }
  c.set('user', user);
  await next();
}

/** Require an authenticated user for a route. */
export async function requireUser(c: Context<AppEnv>, next: Next) {
  const user = c.get('user');
  if (!user) {
    return sendError(c, 401, apiError('UNAUTHORIZED', 'You must be signed in.'));
  }
  await next();
}

/** CSRF protection: for mutating requests, Origin must match an allowed origin. */
export async function csrfMiddleware(c: Context<AppEnv>, next: Next) {
  const method = c.req.method.toUpperCase();
  if (!MUTATING.has(method)) return next();
  const cfg = c.get('config');
  const origin = c.req.header('origin');
  if (!origin) {
    return next();
  }
  const allowed = [cfg.appUrl, cfg.previewOrigin].filter(Boolean);
  const norm = (o: string) => o.replace(/\/+$/, '');
  if (allowed.some((a) => norm(a) === norm(origin))) return next();
  return sendError(c, 403, apiError('FORBIDDEN', 'Cross-origin request blocked (CSRF).'));
}

/** Per-IP rate limiting for a given limiter. */
export function rateLimit(limiter: RateLimiter, message = 'Too many requests.') {
  return async (c: Context<AppEnv>, next: Next) => {
    const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    const key = `${c.req.path}:${ip}`;
    const { ok } = limiter.hit(key);
    if (!ok) {
      return sendError(c, 429, apiError('RATE_LIMITED', message));
    }
    await next();
  };
}

export function clearSessionCookie(c: Context<AppEnv>) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}