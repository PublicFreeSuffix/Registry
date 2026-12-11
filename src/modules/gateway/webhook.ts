/**
 * modules/gateway/webhook — inbound webhook consumption: signature-verified
 * (before rate limiting), persisted with deliveryId unique-constraint
 * idempotency, then re-emitted as same-domain events — "a webhook is one
 * source of events, not a separate channel" (docs/ARCHITECTURE.md §4.2).
 * Unknown event types / extra fields are tolerated (additive-minor protocol).
 */

import { eq } from "drizzle-orm";
import { gatewayDeliveries } from "../../db/schema";
import type { DbLike } from "../../core/db";
import type { EventBus } from "../../core/events/bus";
import { newId } from "../../helpers/id";

export interface WebhookEvent {
  deliveryId: string;
  event: string;
  data: Record<string, unknown>;
}

/** Map registry webhook event names → portal domain events (re-emitted). */
export function mapWebhookEvent(event: string, data: Record<string, unknown>): { type: string; payload: Record<string, unknown> } | null {
  const fqdn = typeof data.fqdn === "string" ? data.fqdn : "";
  const userId = typeof data.portalUserId === "string" ? data.portalUserId : "";
  switch (event) {
    case "domain.registered":
      return { type: "domain.registered", payload: { fqdn, userId, expiresAt: ts(data.expiresAt), handle: data.handle ?? null } };
    case "domain.renewed":
      return { type: "domain.renewed", payload: { fqdn, userId, expiresAt: ts(data.expiresAt) } };
    case "domain.expired":
      return { type: "domain.expired", payload: { fqdn, userId, expiresAt: ts(data.expiresAt) } };
    case "domain.suspended":
      return { type: "domain.suspended", payload: { fqdn, userId } };
    case "domain.reactivated":
      return { type: "domain.reactivated", payload: { fqdn, userId } };
    case "domain.released":
      return { type: "domain.released", payload: { fqdn, userId } };
    case "dns.records.converged":
      return { type: "dns.records.converged", payload: { fqdn, ok: true } };
    case "dns.records.failed":
      return { type: "dns.records.converged", payload: { fqdn, ok: false } };
    case "dns.zone.status":
      return {
        type: "dns.zone.status.changed",
        payload: { fqdn, userId, syncStatus: data.status ?? "pending", suspended: data.suspended === true, reason: data.reason ?? null },
      };
    case "abuse.update":
      return { type: "abuse.updated", payload: { reportId: data.reportId ?? "", fqdn, status: data.status ?? "open", handlingNote: data.reason ?? null } };
    default:
      return null; // tolerated unknown event: persisted, not dispatched
  }
}

function ts(v: unknown): number | null {
  if (typeof v !== "string" || v.length === 0) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export function createWebhookService(db: DbLike, bus: EventBus) {
  return {
    /**
     * Persist + dispatch. Duplicate deliveryId → replay is a no-op returning
     * the first outcome (`{ replayed: true }`).
     */
    async consume(event: WebhookEvent): Promise<{ replayed: boolean }> {
      try {
        await db.insert(gatewayDeliveries).values({
          id: event.deliveryId,
          eventType: event.event,
          payload: JSON.stringify(event.data),
          receivedAt: Date.now(),
        });
      } catch {
        return { replayed: true }; // unique constraint on delivery id → replay
      }
      bus.emit("gateway.webhook.received", { deliveryId: event.deliveryId, eventType: event.event, payload: event.data }, newId("evt"));
      const mapped = mapWebhookEvent(event.event, event.data);
      if (mapped) bus.emit(mapped.type, mapped.payload, event.deliveryId);
      return { replayed: false };
    },

    async alreadyConsumed(deliveryId: string): Promise<boolean> {
      const [row] = await db.select({ id: gatewayDeliveries.id }).from(gatewayDeliveries).where(eq(gatewayDeliveries.id, deliveryId)).limit(1);
      return Boolean(row);
    },
  };
}

export type WebhookService = ReturnType<typeof createWebhookService>;
