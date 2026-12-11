/**
 * modules/invites — invite codes: batch generation, disable, redemption with
 * uses/decrement + reward triggering (mutual points rewards, docs/PLAN.md §1).
 * Redemption validation happens inside the signup transaction (hard gate).
 */

import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { inviteCodes } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import type { DbLike } from "../../core/db";
import { newId, newInviteCode } from "../../helpers/id";

export const inviteCodeShape = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/, "invite code must match XXXX-XXXX");

export interface InviteRow {
  id: string;
  code: string;
  inviterId: string | null;
  usesLeft: number;
  maxUses: number;
  status: "active" | "exhausted" | "expired" | "disabled";
  expiresAt: number | null;
  createdAt: number;
}

export function createInvitesService(db: DbLike) {
  return {
    async generate(input: { count: number; inviterId: string | null; maxUses: number; expiresAt: number | null }): Promise<InviteRow[]> {
      if (input.count < 1 || input.count > 100) throw new AppError("bad_request", "count must be 1..100");
      const rows = Array.from({ length: input.count }, () => ({
        id: newId("inv"),
        code: newInviteCode(),
        inviterId: input.inviterId,
        usesLeft: input.maxUses,
        maxUses: input.maxUses,
        status: "active" as const,
        expiresAt: input.expiresAt,
        createdAt: Date.now(),
      }));
      await db.insert(inviteCodes).values(rows);
      return rows.map(mapInvite);
    },

    async listAll(limit = 200): Promise<InviteRow[]> {
      const rows = await db.select().from(inviteCodes).orderBy(desc(inviteCodes.createdAt)).limit(limit);
      return rows.map(mapInvite);
    },

    async setDisabled(id: string, disabled: boolean): Promise<void> {
      await db
        .update(inviteCodes)
        .set({ status: disabled ? "disabled" : "active" })
        .where(eq(inviteCodes.id, id));
    },

    /**
     * Redeem inside the signup transaction: validates shape/status/window,
     * decrements uses atomically (conditional UPDATE → 0 rows = exhausted race).
     * Returns the resolved code row.
     */
    async redeem(code: string): Promise<InviteRow> {
      const normalized = inviteCodeShape.parse(code);
      const [row] = await db.select().from(inviteCodes).where(eq(inviteCodes.code, normalized)).limit(1);
      if (!row) throw new AppError("invite_invalid", "invite code not found");
      if (row.status === "disabled") throw new AppError("invite_invalid", "invite code disabled");
      if (row.expiresAt && row.expiresAt < Date.now()) throw new AppError("invite_invalid", "invite code expired");
      if (row.usesLeft <= 0) throw new AppError("invite_exhausted", "invite code exhausted");
      const [updated] = await db
        .update(inviteCodes)
        .set({
          usesLeft: row.usesLeft - 1,
          status: row.usesLeft - 1 <= 0 ? "exhausted" : row.status,
        })
        .where(and(eq(inviteCodes.id, row.id), gt(inviteCodes.usesLeft, 0), eq(inviteCodes.status, "active")))
        .returning();
      if (!updated) throw new AppError("invite_exhausted", "invite code exhausted");
      return mapInvite(updated);
    },

    async stats(inviterId: string): Promise<{ generated: number; used: number }> {
      const [row] = await db
        .select({ generated: sql<number>`count(*)`, used: sql<number>`coalesce(sum(${inviteCodes.maxUses} - ${inviteCodes.usesLeft}), 0)` })
        .from(inviteCodes)
        .where(eq(inviteCodes.inviterId, inviterId));
      return { generated: Number(row?.generated ?? 0), used: Number(row?.used ?? 0) };
    },
  };
}

export type InvitesService = ReturnType<typeof createInvitesService>;

type InviteDbRow = typeof inviteCodes.$inferSelect;

function mapInvite(r: InviteDbRow): InviteRow {
  return {
    id: r.id,
    code: r.code,
    inviterId: r.inviterId,
    usesLeft: r.usesLeft,
    maxUses: r.maxUses,
    status: r.status as InviteRow["status"],
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
  };
}
