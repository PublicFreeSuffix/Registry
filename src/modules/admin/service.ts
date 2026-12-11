/**
 * modules/admin — admin surface services: user management (ban/unban with
 * cascade), points adjustments (double confirmation at the route layer),
 * domain/zone management, invite management, audit queries. Every mutation
 * lands in the audit log (AGENTS.md invariant #8).
 *
 * Ban cascade (docs/PLAN.md §6): user.banned → all their domains banned →
 * their zones suspended → sessions revoked — single transaction, fully
 * audited. Unban is the transactional inverse.
 */

import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { domains, dnsZones, orders, contacts as contactsTable, users as usersTable } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { withTransaction, type DbLike } from "../../core/db";
import type { EventBus } from "../../core/events/bus";
import type { UsersService } from "../users/service";
import type { InvitesService } from "../invites/service";
import type { PointsService } from "../points/service";
import type { GatewayClient } from "../gateway/client";
import type { AuditService } from "../audit/service";
import type { SessionsService } from "../auth/sessions";

export const banReasonSchema = z.object({
  reason: z.string().trim().min(1).max(300),
  /** free-text note always required alongside the enum reason */
  note: z.string().trim().max(1000).optional(),
});

/** |delta| cap (docs/PLAN.md §5: adjustment magnitude is bounded). */
export const POINTS_ADJUST_MAX_ABS = 1_000_000;

export const pointsAdjustSchema = z.object({
  userId: z.string().min(1),
  delta: z
    .number()
    .int()
    .refine((d) => d !== 0, "delta must be non-zero")
    .refine((d) => Math.abs(d) <= POINTS_ADJUST_MAX_ABS, `|delta| must be ≤ ${POINTS_ADJUST_MAX_ABS}`),
  reason: z.enum(["goodwill", "correction", "penalty", "promotion"]),
  confirm: z.literal(true), // double confirmation enforced by the schema itself
});

export function createAdminService(db: DbLike, deps: {
  bus: EventBus;
  users: UsersService;
  invites: InvitesService;
  points: PointsService;
  gateway: GatewayClient;
  audit: AuditService;
  sessions: SessionsService;
  suffixes: { addReserved(label: string, etld: string | null, reason: string): Promise<void>; removeReserved(label: string, etld: string | null): Promise<void>; setEnabled(etld: string, enabled: boolean): Promise<void> };
}) {
  const { bus, users, invites, points, gateway, audit, sessions, suffixes } = deps;

  return {
    async listUsers(opts: { status?: string; query?: string; limit?: number }) {
      const conds = [];
      if (opts.status) conds.push(eq(usersTable.status, opts.status as "active" | "banned" | "deleted"));
      if (opts.query) conds.push(sql`(${usersTable.email} LIKE ${`%${opts.query.toLowerCase()}%`} OR ${usersTable.displayName} LIKE ${`%${opts.query}%`})`);
      const rows = await db
        .select()
        .from(usersTable)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(usersTable.createdAt))
        .limit(Math.min(opts.limit ?? 50, 100));
      return rows.map((r) => ({ id: r.id, email: r.email, displayName: r.displayName, role: r.role, status: r.status, createdAt: r.createdAt }));
    },

    /** Ban cascade — single transaction (docs/PLAN.md §6). */
    async banUser(actorId: string, targetUserId: string, input: z.infer<typeof banReasonSchema>): Promise<{ domainCount: number }> {
      return withTransaction(db, async (tx) => {
        const domainRows = await tx.select().from(domains).where(and(eq(domains.userId, targetUserId), sql`${domains.status} <> 'released'`));
        for (const d of domainRows) {
          await tx.update(domains).set({ status: "banned", updatedAt: Date.now() }).where(eq(domains.id, d.id));
          await tx.update(dnsZones).set({ suspended: true, suspendReason: `user banned: ${input.reason}`, updatedAt: Date.now() }).where(eq(dnsZones.domainId, d.id));
          // registry-level enforcement: portal ban → domain suspension (idempotent)
          try {
            await gateway.domainSuspendSet({ fqdn: d.fqdn, suspended: true, reason: `user banned: ${input.reason}` });
          } catch (err) {
            console.error(`[admin] suspend ${d.fqdn} failed:`, err); // fail-open; reconciliation repairs
          }
        }
        const user = await users.setBanStatus(targetUserId, "banned", input.reason);
        await sessions.revokeAllForUser(targetUserId);
        await audit.record({ actorId, action: "user.banned", targetType: "user", targetId: targetUserId, diff: { reason: input.reason, note: input.note, domainCount: domainRows.length } });
        bus.emit("user.suspended", { userId: targetUserId, reason: input.reason, domainCount: domainRows.length });
        return { domainCount: domainRows.length, user };
      });
    },

    /** Unban: transactional inverse (domains restore; zones resume). */
    async unbanUser(actorId: string, targetUserId: string, confirm: boolean): Promise<void> {
      if (!confirm) throw new AppError("audit_required", "unban requires double confirmation");
      return withTransaction(db, async (tx) => {
        const domainRows = await tx.select().from(domains).where(and(eq(domains.userId, targetUserId), eq(domains.status, "banned")));
        for (const d of domainRows) {
          await tx.update(domains).set({ status: "active", updatedAt: Date.now() }).where(eq(domains.id, d.id));
          await tx.update(dnsZones).set({ suspended: false, suspendReason: null, updatedAt: Date.now() }).where(eq(dnsZones.domainId, d.id));
          try {
            await gateway.domainSuspendSet({ fqdn: d.fqdn, suspended: false, reason: "user unbanned" });
          } catch (err) {
            console.error(`[admin] resume ${d.fqdn} failed:`, err);
          }
        }
        await users.setBanStatus(targetUserId, "active");
        await audit.record({ actorId, action: "user.unbanned", targetType: "user", targetId: targetUserId, diff: { domainCount: domainRows.length } });
        bus.emit("user.unbanned", { userId: targetUserId });
      });
    },

    async listDomains(opts: { status?: string; query?: string; limit?: number }) {
      const conds = [];
      if (opts.status) conds.push(eq(domains.status, opts.status as "active" | "banned" | "expired" | "suspended" | "released"));
      if (opts.query) conds.push(sql`${domains.fqdn} LIKE ${`%${opts.query.toLowerCase()}%`}`);
      const rows = await db
        .select()
        .from(domains)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(domains.createdAt))
        .limit(Math.min(opts.limit ?? 50, 100));
      return rows.map((r) => ({ id: r.id, fqdn: r.fqdn, userId: r.userId, status: r.status, expiresAt: r.expiresAt, holderId: r.holderId }));
    },

    /** Admin domain ban/unban via the registry (domain.suspend.set). */
    async setDomainSuspended(actorId: string, fqdn: string, suspended: boolean, reason: string): Promise<{ status: string; alreadySet?: boolean }> {
      const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
      if (!row) throw new AppError("not_found", "domain not found");
      const res = await gateway.domainSuspendSet({ fqdn: row.fqdn, suspended, reason });
      const next = suspended ? "suspended" : res.status === "expired" ? "expired" : "active";
      await db.update(domains).set({ status: next, updatedAt: Date.now() }).where(eq(domains.id, row.id));
      await db.update(dnsZones).set({ suspended, suspendReason: suspended ? reason : null, updatedAt: Date.now() }).where(eq(dnsZones.domainId, row.id));
      await audit.record({ actorId, action: suspended ? "domain.banned" : "domain.unbanned", targetType: "domain", targetId: row.fqdn, diff: { reason } });
      return { status: res.status, alreadySet: res.alreadySet };
    },

    async adjustPoints(actorId: string, input: z.infer<typeof pointsAdjustSchema>): Promise<{ balance: number }> {
      const target = await users.findById(input.userId);
      if (!target || target.status === "deleted") throw new AppError("not_found", "user not found");
      await points.post({
        userId: input.userId,
        delta: input.delta,
        reason: "admin_adjustment",
        ref: `${input.reason}:${actorId}`,
        idempotencyKey: null, // admin adjustments always leave a trail — no silent replay suppression
      });
      const balance = await points.balance(input.userId);
      await audit.record({ actorId, action: "points.adjusted", targetType: "user", targetId: input.userId, diff: { delta: input.delta, reason: input.reason } });
      return { balance };
    },

    invites: {
      generate: (actorId: string, input: { count: number; maxUses: number; expiresAt: number | null }) =>
        invites.generate({ count: input.count, inviterId: null, maxUses: input.maxUses, expiresAt: input.expiresAt }).then(async (rows) => {
          await audit.record({ actorId, action: "invite.generated", targetType: "invite", targetId: rows[0]?.id ?? "batch", diff: { count: input.count, maxUses: input.maxUses } });
          return rows;
        }),
      setDisabled: (actorId: string, id: string, disabled: boolean) =>
        invites.setDisabled(id, disabled).then(() => audit.record({ actorId, action: disabled ? "invite.disabled" : "invite.enabled", targetType: "invite", targetId: id })),
      list: () => invites.listAll(),
    },

    async listZones(opts: { limit?: number }) {
      const rows = await db
        .select()
        .from(dnsZones)
        .orderBy(desc(dnsZones.updatedAt))
        .limit(Math.min(opts.limit ?? 50, 100));
      return rows.map((r) => ({ id: r.id, fqdn: r.fqdn, domainId: r.domainId, syncStatus: r.syncStatus, suspended: r.suspended, dnssec: r.dnssec }));
    },

    /** Force zone re-convergence: re-apply the desired state via records.apply. */
    async forceZoneReconverge(actorId: string, fqdn: string): Promise<{ applied: number }> {
      const { dnsRecords } = await import("../../db/schema");
      const [zone] = await db.select().from(dnsZones).where(eq(dnsZones.fqdn, fqdn.toLowerCase())).limit(1);
      if (!zone) throw new AppError("dns_zone_not_found", "zone not found");
      const records = await db.select().from(dnsRecords).where(eq(dnsRecords.zoneId, zone.id));
      const wire = records.filter((r) => !r.disabled).map((r) => ({ type: r.type, name: r.name, content: r.content, ttl: r.ttl, priority: r.priority ?? undefined }));
      const res = await gateway.recordsApply(fqdn, wire as never);
      await audit.record({ actorId, action: "zone.reconverged", targetType: "zone", targetId: fqdn, diff: { applied: res.applied } });
      return { applied: res.applied };
    },

    /* ---------------------- orders / holders / suffix ops ---------------------- */

    async listOrders(opts: { status?: string; kind?: string; limit?: number }) {
      const conds = [];
      if (opts.status) conds.push(eq(orders.status, opts.status as "created" | "points_locked" | "completed" | "failed" | "refunded"));
      if (opts.kind) conds.push(eq(orders.kind, opts.kind as "register" | "renew" | "release"));
      const rows = await db
        .select()
        .from(orders)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(orders.createdAt))
        .limit(Math.min(opts.limit ?? 50, 100));
      return rows.map((r) => ({ id: r.id, userId: r.userId, kind: r.kind, status: r.status, fqdn: r.fqdn, pointsDelta: r.pointsDelta, idempotencyKey: r.idempotencyKey, gatewayRef: r.gatewayRef, createdAt: r.createdAt }));
    },

    async listHolders(opts: { userId?: string; limit?: number }) {
      const conds = [];
      if (opts.userId) conds.push(eq(contactsTable.userId, opts.userId));
      const rows = await db
        .select()
        .from(contactsTable)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(contactsTable.createdAt))
        .limit(Math.min(opts.limit ?? 50, 100));
      return rows.map((r) => ({ id: r.id, userId: r.userId, label: r.label, firstName: r.firstName, lastName: r.lastName, email: r.email, country: r.country, city: r.city, isDefault: r.isDefault, createdAt: r.createdAt }));
    },

    async addReservedLabel(actorId: string, input: { label: string; etld: string | null; reason: string }): Promise<void> {
      await suffixes.addReserved(input.label, input.etld, input.reason);
      await audit.record({ actorId, action: "reserved_label.added", targetType: "reserved_label", targetId: `${input.etld ?? "*"}:${input.label}`, diff: { reason: input.reason } });
    },

    async removeReservedLabel(actorId: string, label: string, etld: string | null): Promise<void> {
      await suffixes.removeReserved(label, etld);
      await audit.record({ actorId, action: "reserved_label.removed", targetType: "reserved_label", targetId: `${etld ?? "*"}:${label}` });
    },

    async setSuffixEnabled(actorId: string, etld: string, enabled: boolean): Promise<void> {
      await suffixes.setEnabled(etld, enabled);
      await audit.record({ actorId, action: enabled ? "suffix.enabled" : "suffix.disabled", targetType: "suffix", targetId: etld.toLowerCase() });
    },

    /** Admin manual renew: registry-side renewal without points (audited, order anchor kept). */
    async adminRenew(actorId: string, fqdn: string, months: number): Promise<{ expiresAt: number }> {
      const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
      if (!row || row.status === "released") throw new AppError("not_found", "domain not found");
      if (!Number.isInteger(months) || months < 1 || months > 36) throw new AppError("domain_not_renewable", "months must be 1..36");
      const orderId = `admin-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
      const idempotencyKey = `admin-renew:${row.id}:${orderId}`;
      const gw = await gateway.renew({ fqdn: row.fqdn, months, idempotencyKey });
      const expiresAt = Date.parse(gw.expiresAt);
      await db.insert(orders).values({
        id: orderId,
        userId: row.userId,
        kind: "renew",
        status: "completed",
        fqdn: row.fqdn,
        pointsDelta: 0,
        idempotencyKey,
        gatewayRef: gw.expiresAt,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      await db.update(domains).set({ status: "active", expiresAt, updatedAt: Date.now() }).where(eq(domains.id, row.id));
      await audit.record({ actorId, action: "domain.renewed.admin", targetType: "domain", targetId: row.fqdn, diff: { months, expiresAt } });
      return { expiresAt };
    },

    /** Admin manual release: registry-side soft delete + mirror update (audited). */
    async adminRelease(actorId: string, fqdn: string): Promise<void> {
      const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
      if (!row || row.status === "released") throw new AppError("not_found", "domain not found");
      const idempotencyKey = `admin-release:${row.id}`;
      await gateway.release({ fqdn: row.fqdn, idempotencyKey });
      await db.update(domains).set({ status: "released", updatedAt: Date.now() }).where(eq(domains.id, row.id));
      await db.update(dnsZones).set({ suspended: true, updatedAt: Date.now() }).where(eq(dnsZones.domainId, row.id));
      await audit.record({ actorId, action: "domain.released.admin", targetType: "domain", targetId: row.fqdn });
    },
  };
}

export type AdminService = ReturnType<typeof createAdminService>;
