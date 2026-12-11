/**
 * src/index.ts — Worker entry: fetch (Hono app) + scheduled (Cron driver:
 * queue processing + sweeps + catalog sync + authoritative reconciliation,
 * bounded per batch, KV last-run markers so the 10-minute cron tick can host
 * slower jobs).
 */

import { createApp, buildServices } from "./hono-app";
import { eq as eq2 } from "drizzle-orm";
import type { Env } from "./config";
import { jobHandlers } from "./jobs";
import type { D1Queue } from "./core/queue";

const app = createApp();

/** Catalog mirror refresh cadence (docs/PLAN.md §9.2-1: 24h cron sync). */
const CATALOG_SYNC_INTERVAL_MS = 24 * 3_600_000;
/** Authoritative reconciliation cadence (docs/AGENTS.md §8: periodic full compare). */
const RECONCILE_INTERVAL_MS = 6 * 3_600_000;

/**
 * Run a slow cron job at most once per interval — KV last-run marker, written
 * only after success (fail-open: a failed run retries on the next cron tick).
 */
async function runIfDue(cache: Env["CACHE"], marker: string, intervalMs: number, job: () => Promise<void>): Promise<void> {
  try {
    const last = await cache.get(marker);
    if (last && Date.now() - Number(last) < intervalMs) return;
    await job();
    await cache.put(marker, String(Date.now()));
  } catch (err) {
    console.error(`[cron] ${marker} failed (will retry next tick):`, err);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const s = await buildServices(env);
    const handlers = jobHandlers({
      db: s.db as never,
      bus: s.bus,
      queue: s.queue,
      domainsService: s.domains,
      refund: async (userId, orderId, idempotencyKey) => {
        const { orders } = await import("./db/schema");
        const [order] = await s.db.select().from(orders).where(eq2(orders.id, orderId)).limit(1);
        if (!order || order.pointsDelta >= 0) return;
        await s.points.post({ userId, delta: -order.pointsDelta, reason: "order_refund", ref: orderId, idempotencyKey: `${idempotencyKey}:refund` });
      },
      applyZoneStatus: (fqdn, status, suspended, reason) => s.dns.applyZoneStatus(fqdn, status, suspended, reason),
    });

    ctx.waitUntil(
      (async () => {
        // ① queue drain: claim + run due jobs (bounded batch per tick)
        const jobs = await (s.queue as D1Queue).claim(25, Date.now());
        for (const job of jobs) {
          const handler = handlers[job.kind];
          try {
            if (!handler) throw new Error(`no handler for ${job.kind}`);
            await handler(job.payload, { id: job.id });
            await s.queue.complete(job.id);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await s.queue.fail(job.id, message, Date.now() + Math.min(2 ** job.attempts * 60_000, 3_600_000));
          }
        }
        // ② periodic sweeps (cron */10): order timeout reclaim + expiry sweep
        await handlers["order.timeout"]!({}, { id: "cron" });
        await handlers["sweep.expiry"]!({}, { id: "cron" });
        // ③ slow cadence jobs (KV last-run markers gate the */10 ticks):
        //    suffix catalog mirror every 24h + authoritative domain.list reconciliation every 6h
        //    skipped entirely before first-run setup completes (no gateway credentials yet)
        if (await s.settings.isWizardCompleted()) {
          await runIfDue(env.CACHE, "cron:last-catalog-sync", CATALOG_SYNC_INTERVAL_MS, () => s.suffixes.syncFromCatalog().then(() => undefined));
          await runIfDue(env.CACHE, "cron:last-reconcile", RECONCILE_INTERVAL_MS, () => s.domains.reconcileFromRegistry("system").then(() => undefined));
        }
      })(),
    );
  },
};
