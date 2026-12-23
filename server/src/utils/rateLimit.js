/**
 * Creates an in-memory sliding-window rate limiter.
 * Example: 5 messages per 10 seconds per user.
 */
export function createRateLimiter({ maxEvents = 5, windowMs = 10_000 } = {}) {
  const buckets = new Map(); // key -> number[] timestamps

  return {
    check(key, now = Date.now()) {
      const cutoff = now - windowMs;
      const list = (buckets.get(key) || []).filter((ts) => ts > cutoff);

      if (list.length >= maxEvents) {
        const retryAfterMs = Math.max(0, list[0] + windowMs - now);
        buckets.set(key, list);
        return { allowed: false, remaining: 0, retryAfterMs };
      }

      list.push(now);
      buckets.set(key, list);
      return { allowed: true, remaining: maxEvents - list.length, retryAfterMs: 0 };
    },
    reset() {
      buckets.clear();
    },
  };
}
