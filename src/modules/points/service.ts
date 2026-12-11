/**
 * modules/points — append-only ledger (AGENTS.md invariant #7): balance =
 * SUM(delta); every write goes through post() with an idempotency key (unique
 * index — replay-safe); no module may write a balance column (none exists).
 */

import { and, desc, eq, sql } from "drizzle-orm";
import { pointsLedger } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { encodeCursor, decodeCursor } from "../../core/db";
import type { DbLike } from "../../core/db";
import { newId } from "../../helpers/id";

export const PointsReason = {
  signupGrant: "signup_grant",
  inviteReward: "invite_reward",
  orderCharge: "order_charge",
  orderRefund: "order_refund",
  adminAdjustment: "admin_adjustment",
} as const;

export interface PointsService {
  balance(userId: string): Promise<number>;
  post(input: { userId: string; delta: number; reason: string; ref?: string | null; idempotencyKey?: string | null }): Promise<{ id: string; replayed: boolean }>;
  history(userId: string, opts?: { cursor?: string; limit?: number }): Promise<{ items: { id: string; delta: number; reason: string; ref: string | null; createdAt: number }[]; nextCursor: string | null }>;
}

export function createPointsService(db: DbLike): PointsService {
  return {
    async balance(userId) {
      const [row] = await db
        .select({ total: sql<number>`coalesce(sum(${pointsLedger.delta}), 0)` })
        .from(pointsLedger)
        .where(eq(pointsLedger.userId, userId));
      return Number(row?.total ?? 0);
    },

    async post({ userId, delta, reason, ref = null, idempotencyKey = null }) {
      if (idempotencyKey) {
        const [existing] = await db
          .select({ id: pointsLedger.id })
          .from(pointsLedger)
          .where(eq(pointsLedger.idempotencyKey, idempotencyKey))
          .limit(1);
        if (existing) return { id: existing.id, replayed: true };
      }
      const id = newId("ptl");
      try {
        await db.insert(pointsLedger).values({ id, userId, delta, reason, ref, idempotencyKey, createdAt: Date.now() });
      } catch (err) {
        // unique-violation race on the idempotency key → treat as replay
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("UNIQUE constraint")) return { id: idempotencyKey ?? id, replayed: true };
        throw err;
      }
      return { id, replayed: false };
    },

    async history(userId, { cursor, limit = 50 } = {}) {
      const cur = decodeCursor(cursor);
      const PAGE = Math.min(Math.max(limit, 1), 100);
      // keyset on (created_at, id) — stable across same-millisecond rows
      const where = cur
        ? and(eq(pointsLedger.userId, userId), sql`(${pointsLedger.createdAt}, ${pointsLedger.id}) < (${cur[0]}, ${cur[1]})`)
        : eq(pointsLedger.userId, userId);
      const rows = await db.select().from(pointsLedger).where(where).orderBy(desc(pointsLedger.createdAt), desc(pointsLedger.id)).limit(PAGE + 1);
      const hasMore = rows.length > PAGE;
      const page = rows.slice(0, PAGE);
      return {
        items: page.map((r) => ({ id: r.id, delta: r.delta, reason: r.reason, ref: r.ref, createdAt: r.createdAt })),
        nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1]!.createdAt, page[page.length - 1]!.id) : null,
      };
    },
  };
}

/** Charge guard: verify balance inside the caller's transaction, then post the negative delta. */
export async function chargeLocked(points: PointsService, tx: DbLike, input: { userId: string; amount: number; reason: string; ref?: string | null; idempotencyKey?: string | null }): Promise<void> {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${pointsLedger.delta}), 0)` })
    .from(pointsLedger)
    .where(eq(pointsLedger.userId, input.userId));
  const balance = Number(row?.total ?? 0);
  if (balance < input.amount) throw new AppError("insufficient_points", `insufficient points (need ${input.amount}, have ${balance})`);
  await points.post({ userId: input.userId, delta: -input.amount, reason: input.reason, ref: input.ref ?? null, idempotencyKey: input.idempotencyKey ?? null });
}
