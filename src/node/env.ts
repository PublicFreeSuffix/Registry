/**
 * src/node/env.ts — Node binding assembly as a process-wide singleton.
 * Next.js dev reloads modules on change; a fresh better-sqlite3 handle per
 * module evaluation would lock the WAL file — so the env (DB + KV + secrets)
 * is cached on globalThis exactly once per process (same env identity also
 * keeps the per-env services bundle in hono-app.ts warm).
 */

import "dotenv/config";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import Database from "better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import type { Env } from "../config";
import { getSqliteDb } from "../core/db";
import { SqliteKv } from "./kv-sqlite";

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

export const DATA_DIR = resolve(process.env.DATA_DIR ?? join(process.cwd(), "data"));

function buildEnv(): Env {
  mkdirSync(DATA_DIR, { recursive: true });
  const sqlite = new Database(join(DATA_DIR, "registry.sqlite"));
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const db = getSqliteDb(sqlite);
  // instance marker (same convention as test/adapters.ts): tells buildServices
  // the binding is already a drizzle sqlite instance, not a raw D1 handle
  (db as unknown as { __registrySqlite: unknown }).__registrySqlite = db;
  migrate(db as unknown as Parameters<typeof migrate>[0], { migrationsFolder: resolve(process.cwd(), "migrations") });

  const env: Env = {
    DB: db as unknown as Env["DB"],
    CACHE: new SqliteKv(sqlite) as unknown as Env["CACHE"],
  };
  for (const key of SECRET_KEYS) {
    if (process.env[key]) (env as unknown as Record<string, string>)[key] = process.env[key]!;
  }
  return env;
}

const g = globalThis as unknown as { __registryEnv?: Env };

export function getEnv(): Env {
  if (!g.__registryEnv) g.__registryEnv = buildEnv();
  return g.__registryEnv;
}

export function getSqliteHandle(): Database.Database {
  return (getEnv().CACHE as unknown as { sqlite: Database.Database }).sqlite;
}
