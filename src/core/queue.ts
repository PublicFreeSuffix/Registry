/**
 * core/queue.ts — D1 persistent queue (docs/ARCHITECTURE.md §6): claim by
 * conditional UPDATE, bounded batch, capped retries, dead letters. Driver
 * interface is re-bindable (e.g. Cloudflare Queues). Jobs are idempotent and
 * must not enqueue themselves (no cycles).
 */

import { eq, sql } from "drizzle-orm";
import type { D1Drizzle } from "./db";
import { jobs } from "../db/schema";

export interface QueueDriver {
  enqueue(kind: string, payload: Record<string, unknown>, opts?: { runAt?: number; idempotencyKey?: string }): Promise<void>;
  /** claim + return up to `limit` due jobs (status → running, attempts+1) */
  claim(limit: number, now: number): Promise<{ id: string; kind: string; payload: Record<string, unknown>; attempts: number; maxAttempts: number }[]>;
  complete(id: string): Promise<void>;
  fail(id: string, error: string, retryAt: number): Promise<void>;
}

export class D1Queue implements QueueDriver {
  constructor(private db: D1Drizzle, private idGen: () => string = () => crypto.randomUUID()) {}

  async enqueue(kind: string, payload: Record<string, unknown>, opts?: { runAt?: number; idempotencyKey?: string }): Promise<void> {
    const id = opts?.idempotencyKey ?? this.idGen();
    await this.db
      .insert(jobs)
      .values({ id, kind, payload: JSON.stringify(payload), status: "pending", attempts: 0, maxAttempts: 5, runAt: opts?.runAt ?? Date.now(), createdAt: Date.now(), updatedAt: Date.now() })
      .onConflictDoNothing({ target: jobs.id });
  }

  async claim(limit: number, now: number) {
    const rows = await this.db.all<{ id: string; kind: string; payload: string; attempts: number; max_attempts: number }>(
      sql`UPDATE jobs SET status = 'running', attempts = attempts + 1, updated_at = ${now}
          WHERE id IN (SELECT id FROM jobs WHERE status = 'pending' AND run_at <= ${now} ORDER BY run_at LIMIT ${limit})
          RETURNING id, kind, payload, attempts, max_attempts`,
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      payload: JSON.parse(r.payload) as Record<string, unknown>,
      attempts: r.attempts,
      maxAttempts: r.max_attempts,
    }));
  }

  async complete(id: string): Promise<void> {
    await this.db.update(jobs).set({ status: "done", updatedAt: Date.now() }).where(eq(jobs.id, id));
  }

  async fail(id: string, error: string, retryAt: number): Promise<void> {
    const [row] = await this.db.select({ attempts: jobs.attempts, maxAttempts: jobs.maxAttempts }).from(jobs).where(eq(jobs.id, id)).limit(1);
    if (!row) return;
    const dead = row.attempts >= row.maxAttempts;
    await this.db
      .update(jobs)
      .set(dead
        ? { status: "dead", lastError: error.slice(0, 500), updatedAt: Date.now() }
        : { status: "pending", runAt: retryAt, lastError: error.slice(0, 500), updatedAt: Date.now() })
      .where(eq(jobs.id, id));
  }
}

export type JobHandler = (payload: Record<string, unknown>, job: { id: string }) => Promise<void>;
