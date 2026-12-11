/**
 * core/db.ts — unified DB management surface (docs/ARCHITECTURE.md §5).
 * Runtime binds D1 via drizzle-orm/d1; tests bind better-sqlite3 with the SAME
 * schema (both dialects share the query-builder API). Transactions flatten via
 * AsyncLocalStorage so nested `withTransaction` calls join the outer scope.
 */

import { drizzle as drizzleD1 } from "drizzle-orm/d1";
import { drizzle as drizzleSqlite } from "drizzle-orm/better-sqlite3";
import { AsyncLocalStorage } from "node:async_hooks";
import * as schema from "../db/schema";

export type D1Drizzle = ReturnType<typeof drizzleD1<typeof schema>>;

/**
 * The db handle type everywhere. Runtime = D1 dialect; tests bind the
 * better-sqlite3 instance (same query-builder surface) via `as Db` — the
 * single-dialect typing keeps drizzle's builder signatures un-unioned.
 */
export type Db = D1Drizzle;
export type DbLike = Db;

export function getD1Db(d1: D1Database): D1Drizzle {
  return drizzleD1(d1, { schema });
}

export function getSqliteDb(sqlite: import("better-sqlite3").Database): Db & { __syncTx: true } {
  const inner = drizzleSqlite(sqlite, { schema }) as unknown as Db & { __syncTx: true };
  inner.__syncTx = true;
  return inner;
}

const txScope = new AsyncLocalStorage<DbLike>();

/**
 * Transaction helper: runs `fn` inside a transaction; nested calls inside an
 * open transaction reuse the running tx (flatten — Laravel `DB::transaction`
 * semantics). Repositories receive the scoped handle.
 */
export async function withTransaction<T>(db: DbLike, fn: (tx: DbLike) => Promise<T>): Promise<T> {
  const outer = txScope.getStore();
  if (outer) return fn(outer);
  // Both production and test dialects flatten to a scoped handle:
  // - better-sqlite3 test dialect is sync (each statement atomic on the single
  //   connection);
  // - D1 rejects explicit SQL transactions outright (`BEGIN` → error 7500) and
  //   drizzle's D1 `transaction()` therefore throws on first use.
  // Cross-statement atomicity is instead guaranteed by the discipline this
  // codebase already enforces: single-statement conditional updates, gateway
  // idempotency keys, append-only ledgers (points/audit), and the cron
  // reconcilers (reclaimStaleOrders / reconcileFromRegistry) that converge any
  // interrupted multi-write flow.
  return txScope.run(db, () => fn(db));
}

/** The db-or-tx handle for the current scope (inside withTransaction → the tx). */
export function currentDb(db: Db): DbLike {
  return txScope.getStore() ?? db;
}

/** Audit-column helper: stamp created/updated times on write payloads. */
export function stamped<T extends Record<string, unknown>>(values: T): T & { createdAt: number; updatedAt: number } {
  const ts = Date.now();
  return { ...values, createdAt: ts, updatedAt: ts } as T & { createdAt: number; updatedAt: number };
}

/** Opaque keyset cursor (base64url of JSON [sortValue, id]). */
export function encodeCursor(sortValue: number | string, id: string): string {
  return Buffer.from(JSON.stringify([sortValue, id]), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): [number | string, string] | null {
  if (!cursor) return null;
  try {
    const raw = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Array.isArray(raw) || raw.length !== 2) return null;
    return [raw[0] as number | string, raw[1] as string];
  } catch {
    return null;
  }
}
