import { describe, expect, it, vi } from "vitest";
import { TtlCache } from "./ttl-cache";

describe("TtlCache", () => {
  it("caches hits and serves them without re-querying", async () => {
    const lookup = vi.fn(async () => "room-1");
    const cache = new TtlCache(lookup);

    expect(await cache.get("slug")).toBe("room-1");
    expect(await cache.get("slug")).toBe("room-1");
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("caches misses so a nonexistent slug isn't a query per attempt", async () => {
    const lookup = vi.fn(async () => null);
    const cache = new TtlCache(lookup);

    await cache.get("nope");
    await cache.get("nope");
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("re-queries once an entry expires", async () => {
    let now = 1_000;
    const lookup = vi.fn(async () => "room-1");
    const cache = new TtlCache(lookup, { hitTtlMs: 100, now: () => now });

    await cache.get("slug");
    now += 50;
    await cache.get("slug");
    expect(lookup).toHaveBeenCalledTimes(1);

    now += 100;
    await cache.get("slug");
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("misses expire sooner than hits", async () => {
    let now = 1_000;
    const lookup = vi.fn(async () => null);
    const cache = new TtlCache(lookup, {
      hitTtlMs: 10_000,
      missTtlMs: 100,
      now: () => now,
    });

    await cache.get("slug");
    now += 200;
    await cache.get("slug");
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("evicts oldest-first instead of clearing everything", async () => {
    // A wholesale clear at the cap sent every active room back to the database
    // at once; oldest-first keeps the hot entries.
    const lookup = vi.fn(async (key: string) => `id-${key}`);
    const cache = new TtlCache(lookup, { maxEntries: 2 });

    await cache.get("a");
    await cache.get("b");
    await cache.get("c"); // evicts "a"
    expect(cache.size).toBe(2);

    lookup.mockClear();
    await cache.get("c");
    await cache.get("b");
    expect(lookup).not.toHaveBeenCalled(); // both still cached

    await cache.get("a");
    expect(lookup).toHaveBeenCalledTimes(1); // "a" was the one evicted
  });

  it("invalidate forces a re-query", async () => {
    const lookup = vi.fn(async () => "room-1");
    const cache = new TtlCache(lookup);

    await cache.get("slug");
    cache.invalidate("slug");
    await cache.get("slug");
    expect(lookup).toHaveBeenCalledTimes(2);
  });
});
