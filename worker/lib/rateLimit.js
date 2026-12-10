// =============================================
// CONVOC Worker — In-Isolate Sliding Window Rate Limiter
// Note: Enforce strict global rate limits in Cloudflare WAF
// for multi-POP production traffic.
// =============================================

const buckets = new Map();

export function checkRateLimit(key, maxRequests = 120, windowMs = 60_000) {
  const now = Date.now();
  const cutoff = now - windowMs;
  let timestamps = buckets.get(key);
  if (!timestamps) {
    timestamps = [];
    buckets.set(key, timestamps);
  }

  while (timestamps.length > 0 && timestamps[0] <= cutoff) {
    timestamps.shift();
  }

  if (timestamps.length >= maxRequests) {
    const retryAfter = Math.ceil((timestamps[0] + windowMs - now) / 1000);
    return { allowed: false, retryAfter: Math.max(1, retryAfter) };
  }

  timestamps.push(now);

  // Prevent unbounded memory growth across long-lived isolates
  if (buckets.size > 5000) {
    const firstKey = buckets.keys().next().value;
    buckets.delete(firstKey);
  }

  return { allowed: true, remaining: maxRequests - timestamps.length };
}
