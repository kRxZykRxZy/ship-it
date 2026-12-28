import { describe, it, expect } from 'vitest';
import { encrypt, decrypt, randomToken, sha256, generateEncryptionKey } from './crypto.js';

const KEY = new Uint8Array(32).fill(7);

describe('crypto', () => {
  it('encrypt/decrypt round-trips a secret', () => {
    const secret = 'gho_secret-token-value';
    const enc = encrypt(KEY, secret);
    expect(enc).not.toContain(secret);
    expect(decrypt(KEY, enc)).toBe(secret);
  });

  it('produces a unique IV each time (ciphertext differs)', () => {
    const a = encrypt(KEY, 'same');
    const b = encrypt(KEY, 'same');
    expect(a).not.toBe(b);
    expect(decrypt(KEY, a)).toBe(decrypt(KEY, b));
  });

  it('throws on a different key or tampered ciphertext', () => {
    const enc = encrypt(KEY, 'hello');
    expect(() => decrypt(new Uint8Array(32).fill(9), enc)).toThrow();
    // Tamper with the ciphertext portion.
    const [iv, data] = enc.split('.');
    const flipped = data && data[0] === 'A' ? 'B' + data.slice(1) : 'A' + data.slice(1);
    expect(() => decrypt(KEY, `${iv}.${flipped}`)).toThrow();
  });

  it('generates a 32-byte base64 encryption key', () => {
    const k = generateEncryptionKey();
    expect(Buffer.from(k, 'base64')).toHaveLength(32);
  });

  it('randomToken is unique and sha256 is deterministic', () => {
    expect(randomToken()).not.toBe(randomToken());
    expect(sha256('abc')).toBe(sha256('abc'));
    expect(sha256('abc')).not.toBe(sha256('abd'));
  });
});