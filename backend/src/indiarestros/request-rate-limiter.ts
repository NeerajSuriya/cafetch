export class RequestRateLimiter {
  private readonly requestTimestamps: number[] = [];
  private queue = Promise.resolve();

  constructor(private readonly maxPerMinute: number) {
    if (!Number.isSafeInteger(maxPerMinute) || maxPerMinute < 1) {
      throw new Error('Request rate limit must be a positive integer');
    }
  }

  async acquire(): Promise<void> {
    let release!: () => void;
    const previous = this.queue;
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;

    try {
      while (true) {
        const now = Date.now();
        while (this.requestTimestamps[0] !== undefined && now - this.requestTimestamps[0] >= 60_000) {
          this.requestTimestamps.shift();
        }
        if (this.requestTimestamps.length < this.maxPerMinute) {
          this.requestTimestamps.push(Date.now());
          return;
        }

        const oldest = this.requestTimestamps[0] ?? now;
        await new Promise((resolve) => setTimeout(resolve, 60_000 - (now - oldest) + 100));
      }
    } finally {
      release();
    }
  }
}
