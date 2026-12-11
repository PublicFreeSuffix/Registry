/**
 * src/node/server.ts — standalone Node runtime entry (deployment decision
 * 2026-12-11: portal migrates from Cloudflare Workers to a self-hosted Node
 * process on oracle-a1). Same Hono app, same services, same discipline — only
 * the platform adapters change:
 *   DB      → better-sqlite3 file database (WAL, foreign_keys ON, drizzle
 *             migrations applied on boot; idempotent via __drizzle_migrations)
 *   KV/CACHE→ SqliteKv durable adapter (same binding surface as Workers KV)
 *   cron    → in-process interval reusing the Worker `scheduled` handler
 *   secrets → process.env (dotenv), never in the settings DB
 */

import "dotenv/config";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import Database from "better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import worker from "../index";
import type { Env } from "../config";
import { getSqliteDb } from "../core/db";
import { SqliteKv } from "./kv-sqlite";

const PORT = Number(process.env.PORT ?? 8787);
const DATA_DIR = resolve(process.env.DATA_DIR ?? join(process.cwd(), "data"));
mkdirSync(DATA_DIR, { recursive: true });

// ---- database: single file, WAL, FK enforced (tests run FK-off for unit
// primitives; production keeps referential integrity on) ----
const sqlite = new Database(join(DATA_DIR, "registry.sqlite"));
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("busy_timeout = 5000");
const db = getSqliteDb(sqlite);
// instance marker (same convention as test/adapters.ts): tells buildServices
// the binding is already a drizzle sqlite instance, not a raw D1 handle
(db as unknown as { __registrySqlite: unknown }).__registrySqlite = db;
migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: resolve(process.cwd(), "migrations") });

// ---- env assembly: bindings + secrets from process.env ----
const SECRET_KEYS = [
  "SESSION_SECRET",
  "OAUTH_GITHUB_CLIENT_ID",
  "OAUTH_GITHUB_CLIENT_SECRET",
  "OAUTH_GOOGLE_CLIENT_ID",
  "OAUTH_GOOGLE_CLIENT_SECRET",
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET",
  "PORTAL_ORIGIN",
  "DEBUG_ERRORS",
] as const;

const env: Env = {
  DB: db as unknown as Env["DB"],
  CACHE: new SqliteKv(sqlite) as unknown as Env["CACHE"],
};
for (const key of SECRET_KEYS) {
  if (process.env[key]) (env as unknown as Record<string, string>)[key] = process.env[key]!;
}

// ---- cron: reuse the Worker scheduled handler verbatim (queue drain, sweeps,
// 24h catalog sync, 6h authoritative reconciliation via KV last-run markers) ----
const ctx = { waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error("[waitUntil]", e)) } as unknown as ExecutionContext;
const event = { cron: "*/10 * * * *", scheduledTime: Date.now() } as unknown as ScheduledController;
async function tick(): Promise<void> {
  try {
    await worker.scheduled(event, env, ctx);
  } catch (err) {
    console.error("[cron] tick failed:", err);
  }
}
void tick(); // boot-time run: converge anything left over from the previous process
const cronTimer = setInterval(() => void tick(), 10 * 60 * 1000);
cronTimer.unref();

// ---- HTTP: @hono/node-server in front of the same Hono app ----
const server = serve(
  {
    fetch: (request) => worker.fetch(request, env, ctx),
    port: PORT,
    hostname: process.env.HOSTNAME ?? "0.0.0.0",
  },
  (info) => console.log(`[registry-portal] node runtime listening on ${info.address}:${info.port} (data: ${DATA_DIR})`),
);

// ---- graceful shutdown ----
function shutdown(signal: string): void {
  console.log(`[registry-portal] ${signal} received, shutting down`);
  server.close(() => {
    cronTimer.unref();
    sqlite.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
