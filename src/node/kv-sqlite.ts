/**
 * src/node/kv-sqlite.ts — durable KV cache adapter for the standalone Node
 * runtime: the same surface the Workers KV binding exposes to KvCache
 * (get / put{expirationTtl} / delete), backed by a dedicated table in the
 * portal SQLite database file. The cache is lossy by design (docs/PLAN.md §1:
 * only WHOIS snapshots / availability / suffix catalog / feed live here —
 * ledger/billing paths never touch it), so TTLs are best-effort and lazily
 * evicted on read.
 */

import type BetterSqlite3 from "better-sqlite3";

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export class SqliteKv implements KVNamespaceLike {
  private stmtGet: BetterSqlite3.Statement;
  private stmtPut: BetterSqlite3.Statement;
  private stmtDelete: BetterSqlite3.Statement;
  private stmtSweep: BetterSqlite3.Statement;

  constructor(private sqlite: BetterSqlite3.Database) {
    sqlite.exec(
      `CREATE TABLE IF NOT EXISTS node_kv_cache (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        expires_at INTEGER
      )`,
    );
    this.stmtGet = sqlite.prepare("SELECT value, expires_at FROM node_kv_cache WHERE key = ?");
    this.stmtPut = sqlite.prepare(
      "INSERT INTO node_kv_cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at",
    );
    this.stmtDelete = sqlite.prepare("DELETE FROM node_kv_cache WHERE key = ?");
    this.stmtSweep = sqlite.prepare("DELETE FROM node_kv_cache WHERE expires_at IS NOT NULL AND expires_at < ?");
  }

  async get(key: string): Promise<string | null> {
    const row = this.stmtGet.get(key) as { value: string; expires_at: number | null } | undefined;
    if (!row) return null;
    if (row.expires_at !== null && row.expires_at < Date.now()) {
      this.stmtDelete.run(key);
      return null;
    }
    return row.value;
  }

  async put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void> {
    const expiresAt = options?.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null;
    this.stmtPut.run(key, value, expiresAt);
    // opportunistic lazy sweep (keeps the table bounded without a cron)
    if (Math.random() < 0.05) this.stmtSweep.run(Date.now());
  }

  async delete(key: string): Promise<void> {
    this.stmtDelete.run(key);
  }
}
