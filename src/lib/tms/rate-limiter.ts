/**
 * Sliding-window rate limiter per API key (max 30 requests per 60 seconds).
 * Ensures we stay within Dellivery TMS sandbox limits without triggering 429s.
 */
export class KeyedRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly timestampsByKey = new Map<string, number[]>();

  constructor(maxRequests = 30, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  private prune(key: string, now: number): number[] {
    const list = this.timestampsByKey.get(key) ?? [];
    const cutoff = now - this.windowMs;
    const valid = list.filter((ts) => ts > cutoff);
    this.timestampsByKey.set(key, valid);
    return valid;
  }

  async acquire(key: string): Promise<void> {
    while (true) {
      const now = Date.now();
      const valid = this.prune(key, now);

      if (valid.length < this.maxRequests) {
        valid.push(now);
        this.timestampsByKey.set(key, valid);
        return;
      }

      const oldest = valid[0];
      const waitMs = Math.max(50, oldest + this.windowMs - now + 25);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  /**
   * Used when the server explicitly returns 429 with Retry-After.
   */
  getRemainingInWindow(key: string): number {
    const valid = this.prune(key, Date.now());
    return Math.max(0, this.maxRequests - valid.length);
  }
}

export const globalTmsRateLimiter = new KeyedRateLimiter(30, 60_000);
