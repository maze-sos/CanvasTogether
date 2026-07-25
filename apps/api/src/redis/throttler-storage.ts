import { Injectable, Logger } from "@nestjs/common";
import type { ThrottlerStorage } from "@nestjs/throttler";
import type { ThrottlerStorageRecord } from "@nestjs/throttler/dist/throttler-storage-record.interface";
import type { RedisService } from "./redis.service";

/**
 * Redis-backed throttler storage: rate-limit state is shared across API
 * instances, so the API can scale horizontally without per-instance limits.
 *
 * One atomic Lua script per hit (no INCR/EXPIRE race). If Redis is down the
 * limiter FAILS OPEN — requests are allowed and a warning is logged — because
 * losing Redis must degrade abuse protection, never take the product down.
 */
const INCREMENT_LUA = `
local blockTtl = redis.call('PTTL', KEYS[2])
if blockTtl > 0 then
  local hits = tonumber(redis.call('GET', KEYS[1]) or '0')
  local ttl = redis.call('PTTL', KEYS[1])
  return {hits, ttl, 1, blockTtl}
end
-- Block just lapsed but the hit key may still hold an over-limit count
-- (possible when blockDuration < ttl): reset for a fresh window, matching
-- @nestjs/throttler's in-memory reset-on-block-expiry semantics. Strictly
-- greater: hits can only exceed the limit via a block that has now expired
-- (hits == limit is a legitimate at-cap state, not stale).
local hits = tonumber(redis.call('GET', KEYS[1]) or '0')
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[1], '1', 'PX', ARGV[1])
  hits = 1
else
  hits = redis.call('INCR', KEYS[1])
  if hits == 1 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
  end
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
if hits > tonumber(ARGV[2]) then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  return {hits, ttl, 1, tonumber(ARGV[3])}
end
return {hits, ttl, 0, -1}
`;

interface ThrottleClient {
  throttleIncrement(
    hitsKey: string,
    blockKey: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): Promise<[number, number, number, number]>;
}

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private warned = false;

  constructor(private readonly redis: RedisService) {
    // defineCommand → ioredis sends EVALSHA (script cached server-side)
    // instead of retransmitting the Lua source on every throttled request.
    this.redis.client.defineCommand("throttleIncrement", {
      numberOfKeys: 2,
      lua: INCREMENT_LUA,
    });
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const base = `throttle:${throttlerName}:${key}`;
    try {
      const client = this.redis.client as unknown as ThrottleClient;
      const [hits, ttlMs, blocked, blockMs] = await client.throttleIncrement(
        `${base}:hits`,
        `${base}:block`,
        ttl,
        limit,
        blockDuration > 0 ? blockDuration : ttl,
      );
      this.warned = false;
      return {
        totalHits: hits,
        timeToExpire: Math.max(0, Math.ceil(ttlMs / 1000)),
        isBlocked: blocked === 1,
        timeToBlockExpire: Math.max(0, Math.ceil(blockMs / 1000)),
      };
    } catch (err) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn(
          `redis unavailable — rate limiting fails open: ${(err as Error).message}`,
        );
      }
      return {
        totalHits: 1,
        timeToExpire: 0,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }
  }
}
