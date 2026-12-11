/**
 * modules/gateway — the ONLY outbound integration surface (AGENTS.md
 * invariant #6): HMAC-SHA256 signing, `x-registrar-delivery` idempotency
 * keys, typed wrappers for the 31 protocol actions, error mapping with
 * terminal semantics preserved (docs/PROTOCOL.md). Every HTTP call to the
 * registry lives here — no hand-rolled fetches elsewhere (guard-tested).
 */

import { z } from "zod";
import { AppError, GatewayError, isTerminalRegistryCode } from "../../core/exceptions";
import { signHmac, verifyHmac, parseSignatureHeader } from "../../helpers/hmac";
import { newId } from "../../helpers/id";

/* ------------------------------- shared shapes ------------------------------ */

/** Register/rebind contact shape (docs/PROTOCOL.md §3.2 register row). */
export const contactSchema = z.object({
  label: z.string().trim().min(1).max(80).optional(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(320),
  country: z.string().trim().length(2),
  province: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(120),
  address1: z.string().trim().max(200).optional(),
  address2: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  fax: z.string().trim().max(40).optional(),
});
export type GatewayContact = z.infer<typeof contactSchema>;

const fqdn = z.string().trim().min(3).max(253);
const DNS_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA", "PTR", "NS"] as const;

export const recordSchema = z.object({
  type: z.enum(DNS_TYPES),
  name: z.string().trim().min(1).max(253),
  content: z.string().trim().min(1).max(1000),
  ttl: z.number().int().min(60).max(604800),
  priority: z.number().int().min(0).max(65535).optional(),
});
export type GatewayRecord = z.infer<typeof recordSchema>;

/* ----------------------------- client interface ----------------------------- */

export interface GatewayClient {
  /** raw action call (used by typed wrappers; other modules never touch this) */
  call(action: string, payload: Record<string, unknown>, idempotencyKey?: string): Promise<Record<string, unknown>>;
  // typed wrappers (one per protocol action the portal consumes)
  availability(label: string, suffix: string): Promise<{ available: boolean; reason: string | null; labelUnicode: string; fqdnUnicode: string; premium: boolean }>;
  suffixCatalog(): Promise<{ suffixes: { suffix: string; enabled: boolean; minLabelLength: number; maxLabelLength: number; idnRegistrationEnabled: boolean; idnRegistrationResolution: boolean; dnssecEnabled: boolean; registryExpiresAt?: string }[] }>;
  domainList(input: { cursor?: string; limit?: number; fqdn?: string }): Promise<{ items: { fqdn: string; status: string; expiresAt: string; handle: string | null; whoisVerifyDeadlineAt: string | null; whoisHoldAt: string | null; updatedAt: string }[]; nextCursor?: string }>;
  register(input: { fqdn: string; years: number; contact: GatewayContact; idempotencyKey: string }): Promise<{ domainId: string; handle: string | null; expiresAt: string | null; zoneCreated: boolean }>;
  renew(input: { fqdn: string; months: number; idempotencyKey: string }): Promise<{ expiresAt: string }>;
  release(input: { fqdn: string; idempotencyKey: string }): Promise<{ ok: true }>;
  contactRebind(input: { fqdn: string; contact: GatewayContact }): Promise<{ handle: string; verifyDeadlineAt: string | null }>;
  domainSuspendSet(input: { fqdn: string; suspended: boolean; reason?: string }): Promise<{ ok: true; fqdn: string; status: string; alreadySet?: boolean }>;
  whoisLookup(q: string): Promise<Record<string, unknown>>;
  zoneStatus(fqdn: string): Promise<Record<string, unknown>>;
  zoneDnssecSet(fqdn: string, enabled: boolean): Promise<{ ok: true }>;
  recordsApply(fqdn: string, records: GatewayRecord[]): Promise<{ ok: true; zoneId: string; applied: number }>;
  emailSend(input: { to: string; subject: string; body: string; fqdn?: string }): Promise<{ ok: true }>;
  abuseReport(input: { fqdn: string; categories: string[]; description: string; evidenceUrls?: string[]; email: string; locale?: string; portalTicketId: string }): Promise<{ reportId: string; createdAt: string }>;
  abuseStatus(reportId: string): Promise<Record<string, unknown>>;
}

export class HttpGatewayClient implements GatewayClient {
  /** injected fetch — tests bind a stub server here; runtime uses global fetch */
  constructor(
    private readonly config: { url: string; secret: string; fetchImpl?: typeof fetch },
    private readonly idGen: () => string = () => newId("dlv"),
  ) {}

  private fetchImpl(): typeof fetch {
    return this.config.fetchImpl ?? fetch;
  }

  async call(action: string, payload: Record<string, unknown>, idempotencyKey?: string): Promise<Record<string, unknown>> {
    const body = JSON.stringify({ action, payload });
    const ts = Math.floor(Date.now() / 1000);
    const v1 = await signHmac(this.config.secret, ts, body);
    const res = await this.fetchImpl()(`${this.config.url}/api/internal/registrar`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-registrar-signature": `t=${ts},v1=${v1}`,
        ...(idempotencyKey ? { "x-registrar-delivery": idempotencyKey } : {}),
      },
      body,
    });
    const text = await res.text();
    if (res.status >= 400) {
      let code = "internal_error";
      let terminal = false;
      try {
        const parsed = JSON.parse(text) as { error?: string; terminal?: boolean };
        if (parsed.error) code = parsed.error;
        terminal = parsed.terminal ?? isTerminalRegistryCode(code);
      } catch {
        /* non-JSON failure body → generic retryable */
      }
      throw new GatewayError(code, res.status, terminal);
    }
    return JSON.parse(text) as Record<string, unknown>;
  }

  availability(label: string, suffix: string) {
    return this.call("availability", { label, suffix }) as Promise<{ available: boolean; reason: string | null; labelUnicode: string; fqdnUnicode: string; premium: boolean }>;
  }
  suffixCatalog() {
    return this.call("suffix.catalog", {}) as Promise<{ suffixes: { suffix: string; enabled: boolean; minLabelLength: number; maxLabelLength: number; idnRegistrationEnabled: boolean; idnRegistrationResolution: boolean; dnssecEnabled: boolean; registryExpiresAt?: string }[] }>;
  }
  domainList(input: { cursor?: string; limit?: number; fqdn?: string }) {
    return this.call("domain.list", input) as Promise<{ items: { fqdn: string; status: string; expiresAt: string; handle: string | null; whoisVerifyDeadlineAt: string | null; whoisHoldAt: string | null; updatedAt: string }[]; nextCursor?: string }>;
  }
  register(input: { fqdn: string; years: number; contact: GatewayContact; idempotencyKey: string }) {
    return this.call("register", { fqdn: input.fqdn, years: input.years, contact: input.contact, portalOrderId: input.idempotencyKey }, input.idempotencyKey) as Promise<{ domainId: string; handle: string | null; expiresAt: string | null; zoneCreated: boolean }>;
  }
  renew(input: { fqdn: string; months: number; idempotencyKey: string }) {
    return this.call("renew", { fqdn: input.fqdn, months: input.months, portalOrderId: input.idempotencyKey }, input.idempotencyKey) as Promise<{ expiresAt: string }>;
  }
  release(input: { fqdn: string; idempotencyKey: string }) {
    return this.call("release", { fqdn: input.fqdn }, input.idempotencyKey) as Promise<{ ok: true }>;
  }
  contactRebind(input: { fqdn: string; contact: GatewayContact }) {
    return this.call("domain.contact.rebind", input) as Promise<{ handle: string; verifyDeadlineAt: string | null }>;
  }
  domainSuspendSet(input: { fqdn: string; suspended: boolean; reason?: string }) {
    return this.call("domain.suspend.set", input) as Promise<{ ok: true; fqdn: string; status: string; alreadySet?: boolean }>;
  }
  whoisLookup(q: string) {
    return this.call("whois.lookup", { q }) as Promise<Record<string, unknown>>;
  }
  zoneStatus(fqdn: string) {
    return this.call("zone.status", { fqdn }) as Promise<Record<string, unknown>>;
  }
  zoneDnssecSet(fqdn: string, enabled: boolean) {
    return this.call("zone.dnssec.set", { fqdn, enabled }) as Promise<{ ok: true }>;
  }
  recordsApply(fqdn: string, records: GatewayRecord[]) {
    return this.call("records.apply", { fqdn, records }) as Promise<{ ok: true; zoneId: string; applied: number }>;
  }
  emailSend(input: { to: string; subject: string; body: string; fqdn?: string }) {
    return this.call("email.send", input) as Promise<{ ok: true }>;
  }
  abuseReport(input: { fqdn: string; categories: string[]; description: string; evidenceUrls?: string[]; email: string; locale?: string; portalTicketId: string }) {
    return this.call("abuse.report", { fqdn: input.fqdn, categories: input.categories, description: input.description, evidenceUrls: input.evidenceUrls, email: input.email, locale: input.locale, _portalTicketId: input.portalTicketId }) as Promise<{ reportId: string; createdAt: string }>;
  }
  abuseStatus(reportId: string) {
    return this.call("abuse.status", { reportId }) as Promise<Record<string, unknown>>;
  }
}

/* --------------------------- inbound webhook verify --------------------------- */

/**
 * Verify an inbound webhook signature fail-closed (docs/AGENTS.md §8): parse
 * the `t=,v1=` header, enforce the ±5min window, compare HMAC-SHA256 over
 * `${ts}.${rawBody}` with the callback secret. Signature verification happens
 * BEFORE rate limiting and body parsing (64KB cap enforced by the caller).
 */
export async function verifyWebhookSignature(rawBody: string, header: string | null, callbackSecret: string, nowMs = Date.now()): Promise<Record<string, unknown>> {
  const parsed = parseSignatureHeader(header);
  if (!parsed) throw new AppError("forbidden", "invalid webhook signature header");
  if (Math.abs(nowMs / 1000 - parsed.ts) > 300) throw new AppError("forbidden", "webhook timestamp outside window");
  const good = await verifyHmac(callbackSecret, parsed.ts, rawBody, parsed.v1);
  if (!good) throw new AppError("forbidden", "webhook signature mismatch");
  const body = JSON.parse(rawBody) as { deliveryId?: string; event?: string; data?: Record<string, unknown> };
  if (!body.deliveryId || !body.event || !body.data) throw new AppError("bad_request", "webhook body missing required fields");
  return body as unknown as Record<string, unknown>;
}

export interface GatewayConfig {
  url: string;
  secret: string;
  callbackSecret: string;
}
