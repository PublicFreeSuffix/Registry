/**
 * modules/domains — the commerce core: search / register / renew / release /
 * mirror + reconciliation surface. Every money-touching path is transactional:
 * order → points lock → gateway call (idempotency key) → complete or refund
 * (docs/PLAN.md §4.2 order machine). The gateway is the only egress; events
 * drive cross-module reactions.
 */

import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { domains, dnsZones, orders } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { withTransaction, encodeCursor, decodeCursor, type DbLike } from "../../core/db";
import type { EventBus } from "../../core/events/bus";
import { LABEL_RE } from "./types";
import { newId } from "../../helpers/id";
import { addYears } from "../../helpers/time";
import type { PointsService } from "../points/service";
import type { SuffixesService } from "../suffixes/service";
import type { HoldersService } from "../holders/service";
import type { GatewayClient } from "../gateway/client";
import type { AuditService } from "../audit/service";

/* --------------------------------- schemas --------------------------------- */

export const domainSearchSchema = z.object({
  query: z.string().trim().min(1).max(100),
  suffix: z.string().trim().min(1).max(120),
});

export const domainRegisterSchema = z.object({
  suffix: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(100),
  years: z.number().int().min(1).max(10),
  holderId: z.string().min(1),
});

export const domainRenewSchema = z.object({
  fqdn: z.string().trim().min(3).max(253),
  months: z.number().int().min(1).max(36),
});

export const domainReleaseSchema = z.object({ fqdn: z.string().trim().min(3).max(253) });

export const domainListSchema = z.object({
  status: z.enum(["all", "active", "expired", "suspended", "released"]).default("all"),
  query: z.string().trim().max(100).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(20),
});

/* ----------------------------- domain projections --------------------------- */

export interface DomainRow {
  id: string;
  fqdn: string;
  userId: string;
  holderId: string;
  suffixId: string;
  status: string;
  registeredAt: number | null;
  expiresAt: number | null;
  handle: string | null;
  whoisVerifyDeadlineAt: number | null;
  whoisHoldAt: number | null;
  createdAt: number;
}

type DomainDbRow = typeof domains.$inferSelect;

function mapDomain(r: DomainDbRow): DomainRow {
  return {
    id: r.id,
    fqdn: r.fqdn,
    userId: r.userId,
    holderId: r.holderId,
    suffixId: r.suffixId,
    status: r.status,
    registeredAt: r.registeredAt,
    expiresAt: r.expiresAt,
    handle: r.handle,
    whoisVerifyDeadlineAt: r.whoisVerifyDeadlineAt,
    whoisHoldAt: r.whoisHoldAt,
    createdAt: r.createdAt,
  };
}

export function createDomainsService(db: DbLike, deps: {
  bus: EventBus;
  points: PointsService;
  suffixes: SuffixesService;
  holders: HoldersService;
  gateway: GatewayClient;
  audit: AuditService;
  perUserCapDefault: number;
}) {
  const { bus, points, suffixes, holders, gateway, audit } = deps;

  /* ------------------------------ queries ------------------------------ */

  async function listForUser(userId: string, opts: { status?: string; query?: string; cursor?: string; limit?: number } = {}) {
    const cur = decodeCursor(opts.cursor);
    const PAGE = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const conds = [eq(domains.userId, userId)];
    if (opts.status && opts.status !== "all") conds.push(eq(domains.status, opts.status as "active" | "expired" | "suspended" | "released"));
    if (opts.query) conds.push(sql`${domains.fqdn} LIKE ${`%${opts.query.toLowerCase()}%`}`);
    if (cur) conds.push(sql`(${domains.createdAt}, ${domains.id}) < (${cur[0]}, ${cur[1]})`);
    const rows = await db
      .select()
      .from(domains)
      .where(and(...conds))
      .orderBy(desc(domains.createdAt), desc(domains.id))
      .limit(PAGE + 1);
    const hasMore = rows.length > PAGE;
    const page = rows.slice(0, PAGE).map(mapDomain);
    return { items: page, nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1]!.createdAt, page[page.length - 1]!.id) : null };
  }

  async function byFqdn(fqdn: string): Promise<DomainRow | null> {
    const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
    return row ? mapDomain(row) : null;
  }

  async function byFqdnForUser(userId: string, fqdn: string): Promise<DomainRow> {
    const row = await byFqdn(fqdn);
    if (!row || row.userId !== userId) throw new AppError("not_found", "domain not found");
    return row;
  }

  /* ------------------------------ commerce ------------------------------ */

  /**
   * Register (docs/PLAN.md §2.2): validate label/suffix/reserved/cap →
   * transactional order + points lock → gateway register (idempotency key =
   * order idempotency key) → complete; gateway failure auto-refunds (fail →
   * refunded in the same flow — the points lock is a ledger row, refund is a
   * counter-row with the same idempotency suffix).
   */
  async function register(userId: string, input: z.infer<typeof domainRegisterSchema>): Promise<DomainRow> {
    const suffix = await suffixes.byEtld(input.suffix);
    if (!suffix || !suffix.enabled) throw new AppError("suffix_disabled", "suffix not available");
    const label = input.label.toLowerCase();
    if (!LABEL_RE.test(label)) throw new AppError("domain_invalid_label", "label must be a valid LDH label");
    if (label.length < suffix.minLabelLength || label.length > suffix.maxLabelLength) {
      throw new AppError("domain_invalid_label", `label length must be ${suffix.minLabelLength}..${suffix.maxLabelLength}`);
    }
    if (await suffixes.isReserved(label, suffix.etld)) throw new AppError("reserved_label", "label is reserved");
    if (input.years < suffix.minYears || input.years > suffix.maxYears) {
      throw new AppError("domain_not_orderable", `years must be ${suffix.minYears}..${suffix.maxYears}`);
    }
    const holder = await holders.byId(userId, input.holderId);
    if (!holder) throw new AppError("not_found", "holder not found");
    await assertCap(userId, suffix);

    const price = await suffixes.priceFor(suffix.etld, label);
    const total = price.price * input.years;
    const fqdn = `${label}.${suffix.etld}`;
    const orderId = newId("ord");
    const idempotencyKey = `order:${orderId}`;
    const existing = await byFqdn(fqdn);
    if (existing && existing.status !== "released") throw new AppError("domain_taken", "domain already taken");

    // pre-order availability probe (reserved/404-tolerance: registry is authoritative at register time)
    const availability = await suffixes.availability(suffix.etld, label, 0);
    if (!availability.available) {
      throw new AppError(availability.reason === "reserved" ? "reserved_label" : "domain_taken", `domain not available (${availability.reason ?? "taken"})`);
    }

    const contact = holders.toGatewayContact(holder);
    await withTransaction(db, async () => {
      await db.insert(orders).values({
        id: orderId,
        userId,
        kind: "register",
        status: "created",
        fqdn,
        pointsDelta: -total,
        idempotencyKey,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      bus.emit("order.created", { orderId, userId, kind: "register", fqdn, pointsDelta: -total });
      await chargeInTx(userId, total, idempotencyKey);
    });

    try {
      const gw = await gateway.register({ fqdn, years: input.years, contact, idempotencyKey });
      const expiresAt = gw.expiresAt ? Date.parse(gw.expiresAt) : addYears(Date.now(), input.years);
      const [row] = await db
        .insert(domains)
        .values({
          id: newId("dmn"),
          fqdn,
          userId,
          holderId: holder.id,
          suffixId: suffix.id,
          status: "active",
          registeredAt: Date.now(),
          expiresAt,
          gatewayDomainId: gw.domainId,
          handle: gw.handle,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
        .onConflictDoUpdate({ target: domains.fqdn, set: { status: "active", userId, holderId: holder.id, expiresAt, handle: gw.handle, updatedAt: Date.now() } })
        .returning();
      if (gw.zoneCreated) {
        // registry already provisioned the zone → mirror it so DNS management is immediately usable
        await db
          .insert(dnsZones)
          .values({ id: newId("zns"), fqdn, domainId: row!.id, syncStatus: "pending", createdAt: Date.now(), updatedAt: Date.now() })
          .onConflictDoNothing();
      }
      await db.update(orders).set({ status: "completed", gatewayRef: gw.domainId, updatedAt: Date.now() }).where(eq(orders.id, orderId));
      bus.emit("order.completed", { orderId, userId, kind: "register", fqdn, expiresAt });
      bus.emit("domain.registered", { fqdn, userId, expiresAt, handle: gw.handle });
      await audit.record({ actorId: userId, action: "domain.registered", targetType: "domain", targetId: fqdn, diff: { years: input.years, points: total } });
      return mapDomain(row!);
    } catch (err) {
      const code = err instanceof AppError ? err.code : "order_failed";
      await refund(userId, orderId, idempotencyKey);
      await db.update(orders).set({ status: "refunded", updatedAt: Date.now() }).where(eq(orders.id, orderId));
      bus.emit("order.failed", { orderId, userId, kind: "register", fqdn, code: String(code) });
      throw err;
    }
  }

  /** Renew: same machine; months 1..36; revive-from-expired supported by the registry. */
  async function renew(userId: string, input: z.infer<typeof domainRenewSchema>): Promise<DomainRow> {
    const domain = await byFqdnForUser(userId, input.fqdn);
    if (!["active", "expired"].includes(domain.status)) throw new AppError("domain_not_renewable", `cannot renew a ${domain.status} domain`);
    const orderId = newId("ord");
    const idempotencyKey = `order:${orderId}`;
    const price = await suffixes.priceFor(suffixEtld(domain.fqdn), domain.fqdn.split(".")[0] ?? "");
    const months = input.months;
    const total = Math.round((price.price / 12) * months);
    await withTransaction(db, async () => {
      await db.insert(orders).values({
        id: orderId,
        userId,
        kind: "renew",
        status: "created",
        fqdn: domain.fqdn,
        pointsDelta: -total,
        idempotencyKey,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      bus.emit("order.created", { orderId, userId, kind: "renew", fqdn: domain.fqdn, pointsDelta: -total });
      await chargeInTx(userId, total, idempotencyKey);
    });
    try {
      const gw = await gateway.renew({ fqdn: domain.fqdn, months, idempotencyKey });
      const expiresAt = Date.parse(gw.expiresAt);
      const [row] = await db
        .update(domains)
        .set({ status: "active", expiresAt, updatedAt: Date.now() })
        .where(and(eq(domains.id, domain.id), sql`${domains.status} <> 'released'`))
        .returning();
      if (!row) throw new AppError("domain_not_renewable", "domain state changed concurrently");
      await db.update(orders).set({ status: "completed", updatedAt: Date.now() }).where(eq(orders.id, orderId));
      bus.emit("order.completed", { orderId, userId, kind: "renew", fqdn: domain.fqdn, expiresAt });
      bus.emit("domain.renewed", { fqdn: domain.fqdn, userId, expiresAt });
      return mapDomain(row);
    } catch (err) {
      const code = err instanceof AppError ? err.code : "order_failed";
      await refund(userId, orderId, idempotencyKey);
      await db.update(orders).set({ status: "refunded", updatedAt: Date.now() }).where(eq(orders.id, orderId));
      bus.emit("order.failed", { orderId, userId, kind: "renew", fqdn: domain.fqdn, code: String(code) });
      throw err;
    }
  }

  /** Release: soft delete via the registry; the 365-day cooldown is registry-side. */
  async function release(userId: string, fqdn: string): Promise<{ ok: true }> {
    const domain = await byFqdnForUser(userId, fqdn);
    if (!["active", "expired", "suspended"].includes(domain.status)) throw new AppError("domain_not_releasable", `cannot release a ${domain.status} domain`);
    const idempotencyKey = `release:${domain.id}`;
    await gateway.release({ fqdn: domain.fqdn, idempotencyKey });
    await db.update(domains).set({ status: "released", updatedAt: Date.now() }).where(eq(domains.id, domain.id));
    await db.update(dnsZones).set({ suspended: true, updatedAt: Date.now() }).where(eq(dnsZones.domainId, domain.id));
    bus.emit("domain.released", { fqdn: domain.fqdn, userId });
    await audit.record({ actorId: userId, action: "domain.released", targetType: "domain", targetId: domain.fqdn });
    return { ok: true };
  }

  /* --------------------------- mirror / reconciliation --------------------------- */

  /**
   * Apply a registry-authoritative status (webhook or reconciliation). Mirror
   * drift is repaired here — a lost webhook is not an incident, an inconsistent
   * mirror is (AGENTS.md §8).
   */
  async function applyRegistryState(fqdn: string, registry: { status: string; expiresAt: string; handle: string | null; whoisVerifyDeadlineAt: string | null; whoisHoldAt: string | null }): Promise<{ changed: boolean }> {
    const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
    if (!row) return { changed: false };
    const { mapRegistryStatus } = await import("./types");
    const next = mapRegistryStatus(registry.status);
    const prev = row.status;
    const expiresAt = registry.expiresAt ? Date.parse(registry.expiresAt) : row.expiresAt;
    const changed = prev !== next || row.expiresAt !== expiresAt || row.handle !== registry.handle;
    await db
      .update(domains)
      .set({
        status: next,
        expiresAt,
        handle: registry.handle,
        whoisVerifyDeadlineAt: registry.whoisVerifyDeadlineAt ? Date.parse(registry.whoisVerifyDeadlineAt) : null,
        whoisHoldAt: registry.whoisHoldAt ? Date.parse(registry.whoisHoldAt) : null,
        updatedAt: Date.now(),
      })
      .where(eq(domains.id, row.id));
    if (changed) {
      const transition = `${prev}->${next}` as const;
      if (transition === "active->expired") bus.emit("domain.expired", { fqdn, userId: row.userId, expiresAt: expiresAt ?? 0 });
      else if (transition === "active->suspended") bus.emit("domain.suspended", { fqdn, userId: row.userId });
      else if ((prev === "suspended" || prev === "expired") && next === "active") bus.emit("domain.reactivated", { fqdn, userId: row.userId });
      else if (next === "released") bus.emit("domain.released", { fqdn, userId: row.userId });
    }
    return { changed };
  }

  /** Full reconciliation sweep against `domain.list` (docs/AGENTS.md §8). */
  async function reconcileFromRegistry(_userId: string): Promise<{ scanned: number; repaired: number }> {
    let scanned = 0;
    let repaired = 0;
    let cursor: string | undefined;
    do {
      const page = await gateway.domainList({ cursor, limit: 200 });
      for (const item of page.items) {
        scanned += 1;
        const res = await applyRegistryState(item.fqdn, {
          status: item.status,
          expiresAt: item.expiresAt,
          handle: item.handle,
          whoisVerifyDeadlineAt: item.whoisVerifyDeadlineAt,
          whoisHoldAt: item.whoisHoldAt,
        });
        if (res.changed) repaired += 1;
      }
      cursor = page.nextCursor;
    } while (cursor);
    return { scanned, repaired };
  }

  /* ------------------------------- helpers ------------------------------- */

  async function assertCap(userId: string, suffix: { id: string; perUserCap: number | null }) {
    const cap = suffix.perUserCap ?? deps.perUserCapDefault;
    const [row] = await db
      .select({ n: sql<number>`count(*)` })
      .from(domains)
      .where(and(eq(domains.userId, userId), eq(domains.suffixId, suffix.id), sql`${domains.status} <> 'released'`));
    if (Number(row?.n ?? 0) >= cap) throw new AppError("domain_cap_reached", `per-user cap (${cap}) reached for this suffix`);
  }

  async function chargeInTx(userId: string, amount: number, idempotencyKey: string): Promise<void> {
    await withTransaction(db, async () => {
      const balance = await points.balance(userId);
      if (balance < amount) throw new AppError("insufficient_points", `insufficient points (need ${amount}, have ${balance})`);
      await points.post({ userId, delta: -amount, reason: "order_charge", ref: idempotencyKey, idempotencyKey: `${idempotencyKey}:charge` });
    });
  }

  async function refund(userId: string, orderId: string, idempotencyKey: string): Promise<void> {
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!order || order.pointsDelta >= 0) return;
    await points.post({ userId, delta: -order.pointsDelta, reason: "order_refund", ref: orderId, idempotencyKey: `${idempotencyKey}:refund` });
  }

  async function countActive(): Promise<number> {
    const [row] = await db.select({ n: sql<number>`count(*)` }).from(domains).where(sql`${domains.status} <> 'released'`);
    return Number(row?.n ?? 0);
  }

  /** Recent-registrations feed for the landing page — labels are masked for privacy. */
  async function recentRegistrations(limit: number): Promise<{ fqdn: string; registeredAt: number }[]> {
    const rows = await db
      .select({ fqdn: domains.fqdn, registeredAt: domains.registeredAt })
      .from(domains)
      .where(eq(domains.status, "active"))
      .orderBy(desc(domains.registeredAt))
      .limit(Math.min(Math.max(limit, 1), 20));
    return rows
      .filter((r) => r.registeredAt !== null)
      .map((r) => {
        const [label, ...rest] = r.fqdn.split(".");
        const masked = `${(label ?? "?").slice(0, 1)}***.${rest.join(".")}`;
        return { fqdn: masked, registeredAt: r.registeredAt! };
      });
  }

  /**
   * Narrow mirror write for inbound webhook re-emitted events (suspended /
   * reactivated / expired / released): status-only update, no re-emission
   * (the webhook is the source — applying it must not echo new events).
   */
  async function applyMirrorStatus(fqdn: string, status: "active" | "expired" | "suspended" | "released"): Promise<{ changed: boolean }> {
    const [row] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
    if (!row || row.status === status) return { changed: false };
    await db.update(domains).set({ status, updatedAt: Date.now() }).where(eq(domains.id, row.id));
    return { changed: true };
  }

  return {
    listForUser,
    byFqdn,
    byFqdnForUser,
    register,
    renew,
    release,
    applyRegistryState,
    applyMirrorStatus,
    reconcileFromRegistry,
    countActive,
    recentRegistrations,
  };
}

export type DomainsService = ReturnType<typeof createDomainsService>;

export function suffixEtld(fqdn: string): string {
  const parts = fqdn.split(".");
  if (parts.length < 2) throw new AppError("bad_request", "invalid fqdn");
  return parts.slice(1).join(".");
}
