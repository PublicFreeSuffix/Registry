/**
 * core/events/catalog.ts — event type catalog single source (docs/ARCHITECTURE.md
 * §4.2). Events are a public contract: adding/renaming requires a same-commit
 * update of this file, the catalog table in ARCHITECTURE.md and guard anchors.
 * Payloads are self-contained (listeners never query the emitter back).
 */

export interface UserRegisteredEvent {
  type: "user.registered";
  payload: { userId: string; email: string; displayName: string; inviteCode?: string; signupSource: string };
}
export interface UserSuspendedEvent {
  type: "user.suspended";
  payload: { userId: string; reason: string; domainCount: number };
}
export interface UserUnbannedEvent {
  type: "user.unbanned";
  payload: { userId: string };
}
export interface InviteConsumedEvent {
  type: "invite.consumed";
  payload: { inviteId: string; code: string; inviterId: string | null; newUserId: string };
}
export interface InviteRewardIssuedEvent {
  type: "invite.reward.issued";
  payload: { userId: string; inviteId: string; delta: number; side: "inviter" | "invitee" };
}
export interface PointsChargedEvent {
  type: "points.charged";
  payload: { userId: string; delta: number; reason: string; ref: string | null };
}
export interface PointsCreditedEvent {
  type: "points.credited";
  payload: { userId: string; delta: number; reason: string; ref: string | null };
}
export interface OrderCreatedEvent {
  type: "order.created";
  payload: { orderId: string; userId: string; kind: string; fqdn: string; pointsDelta: number };
}
export interface OrderCompletedEvent {
  type: "order.completed";
  payload: { orderId: string; userId: string; kind: string; fqdn: string; expiresAt: number | null };
}
export interface OrderFailedEvent {
  type: "order.failed";
  payload: { orderId: string; userId: string; kind: string; fqdn: string; code: string };
}
export interface DomainRegisteredEvent {
  type: "domain.registered";
  payload: { fqdn: string; userId: string; expiresAt: number | null; handle: string | null };
}
export interface DomainRenewedEvent {
  type: "domain.renewed";
  payload: { fqdn: string; userId: string; expiresAt: number };
}
export interface DomainExpiredEvent {
  type: "domain.expired";
  payload: { fqdn: string; userId: string; expiresAt: number };
}
export interface DomainSuspendedEvent {
  type: "domain.suspended";
  payload: { fqdn: string; userId: string };
}
export interface DomainReleasedEvent {
  type: "domain.released";
  payload: { fqdn: string; userId: string };
}
export interface DomainReactivatedEvent {
  type: "domain.reactivated";
  payload: { fqdn: string; userId: string };
}
export interface DomainContactReboundEvent {
  type: "domain.contact.rebound";
  payload: { fqdn: string; userId: string; holderId: string; holderEmail: string };
}
export interface DomainTransferCompletedEvent {
  type: "domain.transfer.completed";
  payload: { fqdn: string; fromUserId: string; toUserId: string; holderId: string };
}
export interface DnsRecordsAppliedEvent {
  type: "dns.records.applied";
  payload: { fqdn: string; userId: string; applied: number };
}
export interface DnsRecordsConvergedEvent {
  type: "dns.records.converged";
  payload: { fqdn: string; ok: boolean };
}
export interface DnsZoneStatusChangedEvent {
  type: "dns.zone.status.changed";
  payload: { fqdn: string; userId: string; syncStatus: string; suspended: boolean; reason: string | null };
}
export interface AbuseReportedEvent {
  type: "abuse.reported";
  payload: { reportId: string; fqdn: string; categories: string[] };
}
export interface AbuseUpdatedEvent {
  type: "abuse.updated";
  payload: { reportId: string; fqdn: string; status: string; handlingNote: string | null };
}
export interface GatewayWebhookReceivedEvent {
  type: "gateway.webhook.received";
  payload: { deliveryId: string; eventType: string; payload: Record<string, unknown> };
}

export type RegistryEvent =
  | UserRegisteredEvent | UserSuspendedEvent | UserUnbannedEvent
  | InviteConsumedEvent | InviteRewardIssuedEvent
  | PointsChargedEvent | PointsCreditedEvent
  | OrderCreatedEvent | OrderCompletedEvent | OrderFailedEvent
  | DomainRegisteredEvent | DomainRenewedEvent | DomainExpiredEvent | DomainSuspendedEvent
  | DomainReleasedEvent | DomainReactivatedEvent | DomainContactReboundEvent | DomainTransferCompletedEvent
  | DnsRecordsAppliedEvent | DnsRecordsConvergedEvent | DnsZoneStatusChangedEvent
  | AbuseReportedEvent | AbuseUpdatedEvent
  | GatewayWebhookReceivedEvent;

export type EventType = RegistryEvent["type"];
export type EventPayload<T extends EventType> = Extract<RegistryEvent, { type: T }>["payload"];
