/** routes/internal — registry → portal webhook consumption (docs/PROTOCOL.md §4). */

import type { App } from "../core/kernel";
import { ok } from "../core/response";
import { buildServices } from "../hono-app";
import { verifyWebhookSignature } from "../modules/gateway/client";

export function mountInternalRoutes(app: App): void {
  /**
   * Signature verification happens BEFORE rate limiting and before body
   * parsing beyond the 64KB cap (docs/AGENTS.md §8). Duplicate deliveryId →
   * idempotent replay. Unknown event types are tolerated (persisted only).
   */
  app.post("/internal/webhook", async (c) => {
    const s = await buildServices(c.env);
    const raw = await c.req.text();
    if (raw.length > 64 * 1024) return ok(c, { error: "payload too large" }, 400);
    const callbackSecret = (await s.settings.get("gateway.callbackSecret" as never)) ?? "";
    if (!callbackSecret) return ok(c, { error: "channel closed" }, 403);
    const verified = await verifyWebhookSignature(raw, c.req.header("x-registrar-signature") ?? null, callbackSecret);
    const res = await s.webhook.consume({
      deliveryId: String(verified.deliveryId),
      event: String(verified.event),
      data: (verified.data ?? {}) as Record<string, unknown>,
    });
    return ok(c, res);
  });
}
