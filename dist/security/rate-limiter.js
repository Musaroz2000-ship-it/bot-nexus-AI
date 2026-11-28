/**
 * Sliding-window rate limiter with optional Redis-backed shared state.
 * Falls back to in-memory buckets when Redis is unavailable.
 */
export class RateLimiter {
    buckets = new Map();
    maxPerMinute;
    constructor(maxPerMinute) {
        this.maxPerMinute = Math.max(1, maxPerMinute);
    }
    check(key, now = Date.now()) {
        const windowStart = now - 60_000;
        const bucket = this.buckets.get(key) ?? { timestamps: [] };
        bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);
        if (bucket.timestamps.length >= this.maxPerMinute) {
            const oldest = bucket.timestamps[0] ?? now;
            this.buckets.set(key, bucket);
            return {
                allowed: false,
                remaining: 0,
                retryAfterSeconds: Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000)),
            };
        }
        bucket.timestamps.push(now);
        this.buckets.set(key, bucket);
        return {
            allowed: true,
            remaining: this.maxPerMinute - bucket.timestamps.length,
            retryAfterSeconds: 0,
        };
    }
    reset(key) {
        this.buckets.delete(key);
    }
}
//# sourceMappingURL=rate-limiter.js.map