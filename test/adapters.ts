/**
 * test/adapters.ts — in-memory runtime adapters for the test suite: the full
 * Hono app boots in Node against better-sqlite3 (same schema) + a Map-backed
 * KV — no workerd required. Outbound calls (gateway + OAuth) are intercepted
 * via a stubbed global fetch router.
 */

import Database from "better-sqlite3";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { getSqliteDb, type Db } from "../src/core/db";
import type { Env } from "../src/config";

/** Map-backed KV implementing the subset KvCache consumes. */
export class MapKV {
  private store = new Map<string, { value: string; expiresAt: number | null }>();
  async get(key: string): Promise<string | null> {
    const hit = this.store.get(key);
    if (!hit) return null;
    if (hit.expiresAt !== null && hit.expiresAt < Date.now()) {
      this.store.delete(key);
      return null;
    }
    return hit.value;
  }
  async put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void> {
    this.store.set(key, { value, expiresAt: opts?.expirationTtl ? Date.now() + opts.expirationTtl * 1000 : null });
  }
  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }
}

/** Apply all drizzle migrations under migrations/ to an in-memory sqlite. */
export function createTestDb(): { db: Db; sqlite: Database.Database } {
  const sqlite = new Database(":memory:");
  // unit-level: FK off so ledger/audit primitives can post against bare ids;
  // the e2e smoke exercises the full referential path with real user rows
  sqlite.pragma("foreign_keys = OFF");
  const dir = join(process.cwd(), "migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(join(dir, file), "utf8"));
  }
  const db = getSqliteDb(sqlite);
  (db as unknown as { __registrySqlite: Db }).__registrySqlite = db;
  return { db, sqlite };
}

/** Build a test Env whose DB binding carries the sqlite instance marker. */
export function createTestEnv(fetchRouter?: (url: string, init: RequestInit) => Promise<Response | null>): { env: Env; db: Db; kv: MapKV } {
  const { db } = createTestDb();
  const env = {
    DB: db as unknown as Env["DB"],
    CACHE: new MapKV() as unknown as Env["CACHE"],
  } as unknown as Env;
  if (fetchRouter) {
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const res = await fetchRouter(url, init ?? {});
      if (res !== null) return res;
      return original(input as never, init);
    }) as typeof fetch;
  }
  return { env, db, kv: env.CACHE as unknown as MapKV };
}

/** HMAC signature header helper for webhook tests (docs/PROTOCOL.md §2). */
export async function signWebhook(secret: string, body: string): Promise<{ "x-registrar-signature": string }> {
  const ts = Math.floor(Date.now() / 1000);
  const { signHmac } = await import("../src/helpers/hmac");
  return { "x-registrar-signature": `t=${ts},v1=${await signHmac(secret, ts, body)}` };
}
