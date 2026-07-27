/**
 * Small async lookup cache with separate TTLs for hits and misses.
 *
 * Used for slug → roomId and for "does this user still exist", both of which sit
 * on the connect/store/update path and would otherwise be a query every time.
 *
 * Three properties the previous slug cache lacked:
 *  - entries expire, so a room deleted (or recreated) out from under the process
 *    can't wedge writes against a dead id forever;
 *  - misses are cached (briefly), so hammering a nonexistent slug doesn't become
 *    a query per connection attempt;
 *  - eviction is oldest-first (Map preserves insertion order) rather than
 *    clearing everything, which used to send every active room back to the
 *    database at once.
 */
export interface TtlCacheOptions {
  hitTtlMs?: number;
  missTtlMs?: number;
  maxEntries?: number;
  now?: () => number;
}

interface Entry {
  value: string | null;
  expiresAt: number;
}

export class TtlCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inFlight = new Map<string, Promise<string | null>>();
  private readonly hitTtlMs: number;
  private readonly missTtlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(
    private readonly lookup: (key: string) => Promise<string | null>,
    options: TtlCacheOptions = {},
  ) {
    this.hitTtlMs = options.hitTtlMs ?? 60_000;
    this.missTtlMs = options.missTtlMs ?? 10_000;
    this.maxEntries = options.maxEntries ?? 5_000;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.entries.size;
  }

  async get(key: string): Promise<string | null> {
    const now = this.now();
    const cached = this.entries.get(key);
    if (cached && cached.expiresAt > now) return cached.value;
    if (cached) this.entries.delete(key);

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = this.lookup(key).finally(() => {
        this.inFlight.delete(key);
      });
      this.inFlight.set(key, pending);
    }

    const value = await pending;
    this.store(key, value, now);
    return value;
  }

  /** Drop a key so the next read re-queries (used when a write hits a stale id). */
  invalidate(key: string): void {
    this.entries.delete(key);
  }

  private store(key: string, value: string | null, now: number): void {
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
    this.entries.set(key, {
      value,
      expiresAt: now + (value ? this.hitTtlMs : this.missTtlMs),
    });
  }
}
