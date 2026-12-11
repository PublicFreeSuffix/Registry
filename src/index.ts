/**
 * src/index.ts — Worker entry: fetch (Hono app) + scheduled (Cron driver:
 * queue processing + sweeps + reconciliation, bounded per batch).
 */

import { createApp, buildServices } from "./app";
import { eq as eq2 } from "drizzle-orm";
import type { Env } from "./config";
import { jobHandlers } from "./jobs";
import type { D1Queue } from "./core/queue";

const app = createApp();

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
      })(),
    );
  },
};
