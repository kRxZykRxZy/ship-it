/**
 * Low-level crypto helpers: AES-256-GCM encryption for stored third-party
 * tokens, random token generation, and timing-safe comparison.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

const GCM_IV_LEN = 12;
const GCM_TAG_LEN = 16;

/** Encrypt a plaintext string using AES-256-GCM. Returns base64(iv).base64(ciphertext+tag). */
export function encrypt(key: Uint8Array, plaintext: string): string {
  const iv = randomBytes(GCM_IV_LEN);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${Buffer.concat([enc, tag]).toString('base64')}`;
}

/** Decrypt a string produced by `encrypt`. Throws on forged/invalid input. */
export function decrypt(key: Uint8Array, payload: string): string {
  const [ivB64, dataB64] = payload.split('.');
  if (!ivB64 || !dataB64) throw new Error('invalid ciphertext');
  const iv = Buffer.from(ivB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  if (data.length < GCM_TAG_LEN) throw new Error('invalid ciphertext');
  const enc = data.subarray(0, data.length - GCM_TAG_LEN);
  const tag = data.subarray(data.length - GCM_TAG_LEN);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
}

/** 32 random bytes as base64 (for ENCRYPTION_KEY). */
export function generateEncryptionKey(): string {
  return randomBytes(32).toString('base64');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function randomCode(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

/** SHA-256 hex digest of a string (for opaque token hashing at rest). */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Timing-safe equality of two strings. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}