export function createRateLimiter({ maxRequests, windowMs, now = () => Date.now() } = {}) {
  const windows = new Map();

  return {
    consume(clientId) {
      const current = now();
      const entry = windows.get(clientId);

      if (!entry || current - entry.windowStart >= windowMs) {
        windows.set(clientId, { count: 1, windowStart: current });
        return {
          allowed: true,
          limit: maxRequests,
          remaining: maxRequests - 1,
          resetAt: current + windowMs
        };
      }

      if (entry.count >= maxRequests) {
        const resetAt = entry.windowStart + windowMs;
        return {
          allowed: false,
          limit: maxRequests,
          remaining: 0,
          resetAt,
          retryAfter: Math.ceil((resetAt - current) / 1000)
        };
      }

      entry.count += 1;
      return {
        allowed: true,
        limit: maxRequests,
        remaining: maxRequests - entry.count,
        resetAt: entry.windowStart + windowMs
      };
    }
  };
}
