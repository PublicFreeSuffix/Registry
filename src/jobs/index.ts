/**
 * src/jobs — Cron entries + queue workers (docs/ARCHITECTURE.md §6):
 * order timeout reclaim, expiry reminder sweep, authoritative reconciliation
 * (full domain.list comparison), queue retries. Idempotent, bounded batches,
 * capped retries.
 */

import { and, eq, lt, sql } from "drizzle-orm";
import type { D1Drizzle } from "../core/db";
import { orders, domains, dnsZones } from "../db/schema";
import type { EventBus } from "../core/events/bus";
import type { QueueDriver } from "../core/queue";

export const ORDER_TIMEOUT_MS = 24 * 3_600_000;

/** Stale order reclaim: orders stuck in created/points_locked > 24h → failed + refund anchor. */
export async function reclaimStaleOrders(db: D1Drizzle, bus: EventBus, refund: (userId: string, orderId: string, idempotencyKey: string) => Promise<void>): Promise<number> {
  const cutoff = Date.now() - ORDER_TIMEOUT_MS;
  const stale = await db
    .select()
    .from(orders)
    .where(and(sql`${orders.status} IN ('created','points_locked')`, lt(orders.createdAt, cutoff)))
    .limit(200);
  let reclaimed = 0;
  for (const order of stale) {
    await refund(order.userId, order.id, order.idempotencyKey);
    await db.update(orders).set({ status: "refunded", updatedAt: Date.now() }).where(eq(orders.id, order.id));
    bus.emit("order.failed", { orderId: order.id, userId: order.userId, kind: order.kind, fqdn: order.fqdn, code: "order_timeout" });
    reclaimed += 1;
  }
  return reclaimed;
}

/** Expiry reminder sweep: domains inside the 7-day window (in-site notice surface). */
export async function sweepExpiringDomains(db: D1Drizzle): Promise<string[]> {
  const window = Date.now() + 7 * 86_400_000;
  const rows = await db
    .select({ fqdn: domains.fqdn, userId: domains.userId })
    .from(domains)
    .where(and(eq(domains.status, "active"), lt(domains.expiresAt, window), sql`${domains.expiresAt} > ${Date.now()}`))
    .limit(200);
  return rows.map((r) => r.fqdn);
}

export interface JobContext {
  db: D1Drizzle;
  bus: EventBus;
  queue: QueueDriver;
  domainsService: { reconcileFromRegistry(userId: string): Promise<{ scanned: number; repaired: number }> };
  refund: (userId: string, orderId: string, idempotencyKey: string) => Promise<void>;
  applyZoneStatus: (fqdn: string, status: string, suspended: boolean, reason: string | null) => Promise<void>;
}

/** Job handler registry (docs/ARCHITECTURE.md §6 discipline). */
export function jobHandlers(ctx: JobContext): Record<string, (payload: Record<string, unknown>, job: { id: string }) => Promise<void>> {
  return {
    "order.timeout": async () => {
      await reclaimStaleOrders(ctx.db, ctx.bus, ctx.refund);
    },
    "sweep.expiry": async () => {
      await sweepExpiringDomains(ctx.db);
    },
    "reconcile.domains": async () => {
      await ctx.domainsService.reconcileFromRegistry("system");
    },
    "dns.sync.zone": async (payload) => {
      const fqdn = String(payload.fqdn ?? "");
      const [zone] = await ctx.db.select().from(dnsZones).where(eq(dnsZones.fqdn, fqdn)).limit(1);
      if (!zone) return;
      await ctx.applyZoneStatus(fqdn, zone.syncStatus, zone.suspended, zone.suspendReason);
    },
  };
}
