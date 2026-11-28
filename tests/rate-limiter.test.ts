import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/security/rate-limiter.js';

describe('rate limiter', () => {
  it('allows requests under the limit', () => {
    const limiter = new RateLimiter(5);
    for (let i = 0; i < 5; i += 1) {
      expect(limiter.check('user-1').allowed).toBe(true);
    }
  });

  it('blocks requests over the limit and reports retry time', () => {
    const limiter = new RateLimiter(2);
    const now = 1_000_000;
    expect(limiter.check('user-1', now).allowed).toBe(true);
    expect(limiter.check('user-1', now + 1000).allowed).toBe(true);
    const blocked = limiter.check('user-1', now + 2000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('tracks keys independently', () => {
    const limiter = new RateLimiter(1);
    expect(limiter.check('a').allowed).toBe(true);
    expect(limiter.check('b').allowed).toBe(true);
    expect(limiter.check('a').allowed).toBe(false);
  });

  it('frees the window after 60 seconds', () => {
    const limiter = new RateLimiter(1);
    const now = 2_000_000;
    expect(limiter.check('a', now).allowed).toBe(true);
    expect(limiter.check('a', now + 30_000).allowed).toBe(false);
    expect(limiter.check('a', now + 61_000).allowed).toBe(true);
  });
});
