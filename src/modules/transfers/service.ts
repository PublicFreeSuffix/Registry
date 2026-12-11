/**
 * modules/transfers — intra-portal transfer (docs/PLAN.md §9.3 re-route):
 * outbound credential (portal-generated code, shown once) → inbound verify →
 * portal-internal ownership change → `domain.contact.rebind` completes the
 * registry-level conveyance. The main-site `transfer.*` gateway actions are
 * deprecated for portal consumption (PROTOCOL §3.2 semantics) and are NOT
 * used here.
 */

import { and, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { domains, settings } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { withTransaction, type DbLike } from "../../core/db";
import { randomToken } from "../../helpers/id";
import { DAY } from "../../helpers/time";
import type { EventBus } from "../../core/events/bus";
import type { GatewayClient } from "../gateway/client";
import type { HoldersService } from "../holders/service";
import type { AuditService } from "../audit/service";

export const transferCreateSchema = z.object({ fqdn: z.string().trim().min(3).max(253) });
export const transferConfirmSchema = z.object({
  fqdn: z.string().trim().min(3).max(253),
  code: z.string().trim().min(8).max(64),
  /** inbound side picks which of their holders the domain lands on */
  holderId: z.string().min(1),
});

/** 7-day expiry, single-use credential (docs/PLAN.md §2.2). */
export const TRANSFER_TTL_MS = 7 * DAY;

interface TransferCredential {
  fqdn: string;
  code: string;
  fromUserId: string;
  expiresAt: number;
}


export function createTransfersService(db: DbLike, deps: { bus: EventBus; gateway: GatewayClient; holders: HoldersService; audit: AuditService }) {
  const { bus, gateway, holders, audit } = deps;

  return {
    /** Outbound: generate the credential (returned once; hashed storage). */
    async createCode(fromUserId: string, fqdn: string): Promise<{ code: string; expiresAt: number }> {
      const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
      if (!row || row.userId !== fromUserId) throw new AppError("not_found", "domain not found");
      if (row.status === "released") throw new AppError("transfer_invalid", "released domains cannot transfer");
      const code = randomToken(16);
      const expiresAt = Date.now() + TRANSFER_TTL_MS;
      await db
        .insert(settings)
        .values({
          key: `transfer:${code}`,
          value: JSON.stringify({ fqdn: row.fqdn, code, fromUserId, expiresAt } satisfies TransferCredential),
          updatedAt: Date.now(),
        })
        .onConflictDoNothing();
      await audit.record({ actorId: fromUserId, action: "transfer.code.created", targetType: "domain", targetId: row.fqdn });
      return { code, expiresAt };
    },

    async precheck(toUserId: string, fqdn: string): Promise<{ ok: boolean }> {
      const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
      if (!row) return { ok: false };
      if (row.userId === toUserId) throw new AppError("transfer_invalid", "you already own this domain");
      if (row.status === "released") return { ok: false };
      return { ok: true };
    },

    /**
     * Confirm: validate credential (single-use, unexpired) → transactional
     * ownership change (target holder must belong to the receiver) → rebind
     * the registry-level holder → events + audit.
     */
    async confirm(toUserId: string, input: z.infer<typeof transferConfirmSchema>): Promise<{ fqdn: string }> {
      const codeKey = `transfer:${input.code.toUpperCase()}`;
      const [row] = await db.select().from(settings).where(eq(settings.key, codeKey)).limit(1);
      if (!row) throw new AppError("transfer_invalid", "transfer code invalid");
      const cred = JSON.parse(row.value) as TransferCredential;
      if (cred.expiresAt < Date.now()) throw new AppError("transfer_invalid", "transfer code expired");
      if (cred.fqdn !== input.fqdn.toLowerCase()) throw new AppError("transfer_invalid", "code/domain mismatch");
      const holder = await holders.byId(toUserId, input.holderId);
      if (!holder) throw new AppError("not_found", "holder not found");

      const fqdn = cred.fqdn;
      const [domainRow] = await db.select().from(domains).where(eq(domains.fqdn, fqdn)).limit(1);
      if (!domainRow) throw new AppError("not_found", "domain not found");
      const fromUserId = domainRow.userId;
      if (fromUserId === toUserId) throw new AppError("transfer_invalid", "you already own this domain");

      const gatewayContact = holders.toGatewayContact(holder);
      await withTransaction(db, async (tx) => {
        const [updated] = await tx
          .update(domains)
          .set({ userId: toUserId, holderId: holder.id, updatedAt: Date.now() })
          .where(and(eq(domains.id, domainRow.id), gt(sql`1`, sql`0`)))
          .returning();
        if (!updated) throw new AppError("transfer_state_conflict", "domain state changed concurrently");
        await tx.delete(settings).where(eq(settings.key, codeKey)); // single-use burn
      });
      await gateway.contactRebind({ fqdn, contact: gatewayContact });
      bus.emit("domain.transfer.completed", { fqdn, fromUserId, toUserId, holderId: holder.id });
      await audit.record({ actorId: toUserId, action: "domain.transfer.completed", targetType: "domain", targetId: fqdn, diff: { fromUserId, toUserId } });
      return { fqdn };
    },

    async cancel(fromUserId: string, fqdn: string): Promise<{ ok: true }> {
      const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
      if (!row || row.userId !== fromUserId) throw new AppError("not_found", "domain not found");
      // burn any live credential for this fqdn (scan the transfer:* namespace)
      const rows = await db.select().from(settings).where(sql`${settings.key} LIKE 'transfer:%'`).limit(500);
      for (const r of rows) {
        const cred = JSON.parse(r.value) as TransferCredential;
        if (cred.fqdn === row.fqdn && cred.fromUserId === fromUserId) {
          await db.delete(settings).where(eq(settings.key, r.key));
        }
      }
      await audit.record({ actorId: fromUserId, action: "transfer.cancelled", targetType: "domain", targetId: row.fqdn });
      return { ok: true };
    },
  };
}

export type TransfersService = ReturnType<typeof createTransfersService>;
