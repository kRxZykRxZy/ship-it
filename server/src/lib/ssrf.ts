/**
 * SSRF guard for user-supplied AI base URLs.
 * - HTTPS only (never follow redirects).
 * - Reject literal loopback/private addresses.
 * - Resolve hostnames to addresses and reject any that are loopback/private.
 */

import { lookup } from 'node:dns/promises';

/** IPv4 private/loopback/space ranges + IPv6 loopback/ULA/link-local. */
export function isPrivateIp(ip: string): boolean {
  const v6 = ip.includes(':');
  if (v6) {
    const host = ip.toLowerCase().split('%')[0];
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fc') || host.startsWith('fd')) return true; // fc00::/7 ULA
    if (host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    // IPv4-mapped
    const m = host.match(/::ffff:(\d+\.\d+\.\d+\.\d+)/);
    if (m) return isPrivateIp(m[1]);
    return false;
  }
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return false;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  return false;
}

const BLOCKED_HOSTNAMES = new Set(['localhost', 'localtest.me', 'lvh.me', '127.0.0.1', '::1']);

/** Resolve a hostname and return false if any address is private/loopback. */
export async function hostnameIsSafe(hostname: string): Promise<boolean> {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (BLOCKED_HOSTNAMES.has(host)) return false;
  if (host.endsWith('.local')) return false;
  if (host.includes(':')) return !isPrivateIp(host);
  try {
    const { address } = await lookup(host, { verbatim: true });
    return !isPrivateIp(address.split(',')[0]);
  } catch {
    // Unresolvable hostnames are rejected (prevent DNS rebinding surprises).
    return false;
  }
}

/** Validate a user-supplied AI base URL against the SSRF guard. */
export async function assertSafeHttpOrigin(value: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return hostnameIsSafe(parsed.hostname);
}

/** Synchronous cheap check (literals only) used for the mock path. */
export function httpOriginIsSafe(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase();
  return !BLOCKED_HOSTNAMES.has(host) && !isPrivateIp(host);
}