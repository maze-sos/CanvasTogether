import type { OnModuleDestroy } from "@nestjs/common";
import { Injectable, Logger } from "@nestjs/common";
import Redis from "ioredis";
import { env } from "../env";

/**
 * Isolates the Redis SDK from the rest of the app. If Redis is unavailable the
 * canvas keeps working — callers get graceful nulls, not crashes.
 */
@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  readonly client: Redis;

  constructor() {
    this.client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      lazyConnect: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });
    this.client.on("error", (err) => this.logger.warn(`redis: ${err.message}`));
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.client.ping()) === "PONG";
    } catch {
      return false;
    }
  }

  /**
   * Claim an idempotency key (SET NX EX).
   *
   * The three outcomes are reported separately on purpose: "I won the slot" and
   * "Redis is unreachable" used to be indistinguishable (both `null`), so every
   * retry during a Redis outage created another room while looking idempotent.
   */
  async claim(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<
    | { state: "acquired" }
    | { state: "existing"; value: string }
    | { state: "unavailable" }
  > {
    try {
      const set = await this.client.set(key, value, "EX", ttlSeconds, "NX");
      if (set === "OK") return { state: "acquired" };
      const existing = await this.client.get(key);
      // The key expired between SET NX and GET — treat as ours.
      if (existing === null) return { state: "acquired" };
      return { state: "existing", value: existing };
    } catch (err) {
      this.logger.warn(
        `idempotency unavailable, degrading: ${(err as Error).message}`,
      );
      return { state: "unavailable" };
    }
  }

  /**
   * A concurrent request holds the idempotency key as "pending": wait for it to
   * publish its result. Returns the resolved value, or null if it hasn't
   * published within the timeout — in which case the caller must NOT proceed to
   * create its own copy (that is precisely the duplicate this guards against).
   */
  async awaitPending(
    key: string,
    timeoutMs = 5000,
    pollMs = 100,
  ): Promise<string | null> {
    const deadline = Date.now() + timeoutMs;
    try {
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, pollMs));
        const value = await this.client.get(key);
        if (value && value !== "pending") return value;
      }
    } catch {
      // Redis went away mid-wait — fall through to null
    }
    return null;
  }

  async onModuleDestroy() {
    await this.client.quit().catch(() => this.client.disconnect());
  }
}
