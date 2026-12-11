/**
 * core/cache.ts — KV cache helper (docs/ARCHITECTURE.md §7): key convention
 * `<module>:<entity>:<key>:<version>` (versioned keys prevent stale residue),
 * explicit TTL seconds, getOrSet. Only lossy caches live in KV; ledger/billing
 * paths never touch this.
 */

export interface CacheDriver {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
  /** fixed-window counter for rate limiting (low precision) */
  increment(key: string, windowSeconds: number): Promise<number>;
}

export class KvCache implements CacheDriver {
  constructor(private kv: KVNamespace) {}

  async get(key: string): Promise<string | null> {
    return this.kv.get(key);
  }
  async put(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.kv.put(key, value, { expirationTtl: Math.max(60, ttlSeconds) });
  }
  async delete(key: string): Promise<void> {
    await this.kv.delete(key);
  }
  async increment(key: string, windowSeconds: number): Promise<number> {
    const existing = await this.kv.get(key);
    const next = (existing ? parseInt(existing, 10) : 0) + 1;
    await this.kv.put(key, String(next), { expirationTtl: Math.max(60, windowSeconds) });
    return next;
  }
}

export const CACHE_VERSION = "v1";
export function cacheKey(module: string, entity: string, key: string): string {
  return `${module}:${entity}:${key}:${CACHE_VERSION}`;
}

export class Cache {
  constructor(private driver: CacheDriver) {}

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.driver.get(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async putJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    await this.driver.put(key, JSON.stringify(value), ttlSeconds);
  }

  async getOrSet<T>(key: string, ttlSeconds: number, produce: () => Promise<T>): Promise<T> {
    const hit = await this.getJson<T>(key);
    if (hit !== null) return hit;
    const value = await produce();
    await this.putJson(key, value, ttlSeconds);
    return value;
  }

  async delete(key: string): Promise<void> {
    await this.driver.delete(key);
  }

  async increment(key: string, windowSeconds: number): Promise<number> {
    return this.driver.increment(key, windowSeconds);
  }
}
