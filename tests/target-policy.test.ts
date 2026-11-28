import { describe, expect, it } from 'vitest';
import {
  checkTargetPolicy,
  detectTargetType,
  isPrivateAddress,
  normalizeTarget,
} from '../src/modules/cyber/target-policy.js';
import { AccessDeniedError, ValidationError } from '../src/utils/errors.js';

describe('target policy', () => {
  it('classifies targets', () => {
    expect(detectTargetType('example.com')).toBe('domain');
    expect(detectTargetType('sub.example.co.uk')).toBe('domain');
    expect(detectTargetType('192.168.1.1')).toBe('ipv4');
    expect(detectTargetType('999.1.1.1')).toBe('invalid');
    expect(detectTargetType('not a domain!')).toBe('invalid');
  });

  it('normalizes URLs to hosts', () => {
    expect(normalizeTarget('https://example.com/path?q=1')).toBe('example.com');
    expect(normalizeTarget('http://Example.COM')).toBe('example.com');
  });

  it('allows allowlisted active scans without confirmation', () => {
    const allowed = new Set(['example.com']);
    expect(() =>
      checkTargetPolicy({
        target: 'example.com',
        allowedTargets: allowed,
        confirmed: false,
        active: true,
      }),
    ).not.toThrow();
  });

  it('requires confirmation for non-allowlisted active scans', () => {
    expect(() =>
      checkTargetPolicy({
        target: 'example.org',
        allowedTargets: new Set(),
        confirmed: false,
        active: true,
      }),
    ).toThrow(AccessDeniedError);
  });

  it('allows passive scans of confirmed targets', () => {
    expect(() =>
      checkTargetPolicy({
        target: 'example.org',
        allowedTargets: new Set(),
        confirmed: true,
        active: true,
      }),
    ).not.toThrow();
    expect(() =>
      checkTargetPolicy({
        target: 'example.org',
        allowedTargets: new Set(),
        confirmed: true,
        active: false,
      }),
    ).not.toThrow();
  });

  it('rejects invalid targets', () => {
    expect(() =>
      checkTargetPolicy({
        target: '!!',
        allowedTargets: new Set(),
        confirmed: true,
        active: false,
      }),
    ).toThrow(ValidationError);
  });

  it('detects private addresses', () => {
    expect(isPrivateAddress('127.0.0.1')).toBe(true);
    expect(isPrivateAddress('10.0.0.5')).toBe(true);
    expect(isPrivateAddress('192.168.0.1')).toBe(true);
    expect(isPrivateAddress('8.8.8.8')).toBe(false);
    expect(isPrivateAddress('localhost')).toBe(true);
  });
});
