/**
 * src/node/cron.ts — standalone cron beat for the Next.js deployment model.
 * Next.js (next dev / next start) owns HTTP; this process owns the periodic
 * side of the former Worker `scheduled` handler: queue drain, sweeps, 24h
 * catalog sync and 6h authoritative reconciliation (KV last-run markers).
 * Run alongside the web process: `pnpm cron` (supervisor/systemd unit).
 */

import { getEnv } from "./env";
import worker from "../index";

const ctx = { waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error("[waitUntil]", e)) } as unknown as ExecutionContext;
const event = { cron: "*/10 * * * *", scheduledTime: Date.now() } as unknown as ScheduledController;

async function tick(): Promise<void> {
  try {
    await worker.scheduled(event, getEnv(), ctx);
    console.log("[cron] tick ok", new Date().toISOString());
  } catch (err) {
    console.error("[cron] tick failed:", err);
  }
}

void tick(); // boot-time run: converge anything left over from the previous process
setInterval(() => void tick(), 10 * 60 * 1000).unref();
console.log("[cron] beat started (every 10 min)");
