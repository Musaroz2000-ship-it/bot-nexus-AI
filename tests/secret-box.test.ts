import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, keyHint } from '../src/security/secret-box.js';

const SECRET = 'unit-test-secret-0123456789abcdef';

describe('secret-box', () => {
  it('roundtrips a secret', () => {
    const payload = encryptSecret('sk-or-v1-abc123', SECRET);
    expect(payload.startsWith('v1:')).toBe(true);
    expect(decryptSecret(payload, SECRET)).toBe('sk-or-v1-abc123');
  });

  it('produces unique ciphertexts for the same plaintext', () => {
    const a = encryptSecret('same-plain', SECRET);
    const b = encryptSecret('same-plain', SECRET);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, SECRET)).toBe('same-plain');
    expect(decryptSecret(b, SECRET)).toBe('same-plain');
  });

  it('rejects tampered payloads', () => {
    const payload = encryptSecret('sensitive', SECRET);
    const tampered = `${payload.slice(0, -4)}AAAA`;
    expect(() => decryptSecret(tampered, SECRET)).toThrow();
  });

  it('rejects payloads encrypted with another secret', () => {
    const payload = encryptSecret('sensitive', SECRET);
    expect(() => decryptSecret(payload, 'another-secret-0123456789abcdef')).toThrow();
  });

  it('refuses weak secrets', () => {
    expect(() => encryptSecret('x', 'short')).toThrow(/USER_KEYS_SECRET/);
    expect(() => decryptSecret('v1:a:b:c', 'short')).toThrow(/USER_KEYS_SECRET/);
  });

  it('masks key hints', () => {
    expect(keyHint('sk-or-v1-1234567890abcdef')).toBe('****cdef');
    expect(keyHint('short')).toBe('****rt');
  });
});
