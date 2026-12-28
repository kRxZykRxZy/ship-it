/** Stateless session cookie using a signed JWT (HS256). */

import { SignJWT, jwtVerify } from 'jose';
import { Config } from '../config.js';

const SESSION_COOKIE = 'shipit_session';
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface SessionClaims {
  sub: string; // user id
}

function key(config: Config): Uint8Array {
  return new TextEncoder().encode(config.sessionSecret);
}

export async function createSession(config: Config, userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS)
    .sign(key(config));
}

export async function verifySession(config: Config, token: string): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key(config), { algorithms: ['HS256'] });
    if (!payload.sub) return null;
    return { sub: payload.sub };
  } catch {
    return null;
  }
}

export function sessionCookieOptions(config: Config) {
  const isProd = config.nodeEnv === 'production';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  };
}

export { SESSION_COOKIE };