/**
 * modules/dns — portal DNS control plane: desired-state records (single-record
 * CRUD + BIND-lite batch), one-shot records.apply submission, dedicated NS
 * panel (apex only, ≥2 records), DNSSEC switch and zone status convergence
 * (webhook + polling). The registry owns apex NS — the portal panel only
 * reads them (docs/PROTOCOL.md §3.2 records.apply semantics).
 */

import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { dnsRecords, dnsZones } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { newId } from "../../helpers/id";
import type { DbLike } from "../../core/db";
import type { EventBus } from "../../core/events/bus";
import type { GatewayClient, GatewayRecord } from "../gateway/client";

export const DNS_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA", "PTR", "NS"] as const;
export type DnsType = (typeof DNS_TYPES)[number];

export const recordInputSchema = z.object({
  type: z.enum(DNS_TYPES),
  /** name in FQDN form; apex = the fqdn itself */
  name: z.string().trim().min(1).max(253),
  content: z.string().trim().min(1).max(1000),
  ttl: z.number().int().min(60).max(604800).default(3600),
  priority: z.number().int().min(0).max(65535).optional(),
  disabled: z.boolean().default(false),
});

const CONTENT_RE: Record<DnsType, RegExp> = {
  A: /^(\d{1,3}\.){3}\d{1,3}$/,
  AAAA: /^[0-9a-f:]{2,45}$/i,
  CNAME: /^[a-z0-9.-]{1,253}$/,
  MX: /^[a-z0-9.-]{1,253}$/,
  TXT: /^.{1,1000}$/,
  SRV: /^[a-z0-9.-]{1,253}$/,
  CAA: /^\d+\s+\S+\s+"[^"]+"$/,
  PTR: /^[a-z0-9.-]{1,253}$/,
  NS: /^[a-z0-9.-]{1,253}$/,
};

export function validateRecordContent(type: DnsType, content: string): void {
  if (!CONTENT_RE[type].test(content)) throw new AppError("dns_record_invalid", `invalid ${type} content`);
  if (type === "A") {
    for (const octet of content.split(".")) {
      const n = Number(octet);
      if (!Number.isInteger(n) || n < 0 || n > 255) throw new AppError("dns_record_invalid", "invalid IPv4 octet");
    }
  }
}

/** normalize a record name to FQDN form inside the zone (apex = the fqdn itself). */
export function normalizeName(name: string, zoneFqdn: string): string {
  const n = name.trim().toLowerCase().replace(/\.$/, "");
  if (n === zoneFqdn || n === "@") return zoneFqdn;
  return n.includes(".") ? n : `${n}.${zoneFqdn}`;
}

/**
 * BIND-lite line parser (docs/PLAN.md §5): `name TTL IN TYPE content` or
 * `TYPE name content [priority]`; per-line error positioning; merge/replace
 * explicit; ≤500 lines per run.
 */
export function parseBindLite(text: string, zoneFqdn: string): { records: z.infer<typeof recordInputSchema>[]; errors: { line: number; message: string }[] } {
  const records: z.infer<typeof recordInputSchema>[] = [];
  const errors: { line: number; message: string }[] = [];
  const lines = text.split(/\r?\n/);
  if (lines.length > 500) throw new AppError("dns_batch_invalid", "more than 500 lines per run");
  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith(";")) return;
    try {
      const tokens = line.split(/\s+/);
      let type: DnsType;
      let name: string;
      let ttl = 3600;
      let content: string;
      let priority: number | undefined;
      const isType = (t: string | undefined) => DNS_TYPES.includes((t ?? "").toUpperCase() as DnsType);
      if (isType(tokens[0])) {
        // form: TYPE name content [priority]
        type = tokens[0]!.toUpperCase() as DnsType;
        name = tokens[1] ?? "@";
        const rest = tokens.slice(2);
        if ((type === "MX" || type === "SRV") && rest.length > 1 && /^\d+$/.test(rest.at(-1)!)) {
          priority = Number(rest.at(-1));
          content = rest.slice(0, -1).join(" ");
        } else {
          content = rest.join(" ");
        }
      } else {
        // form: name [ttl] [IN] TYPE content [priority]
        name = tokens[0]!;
        let i = 1;
        if (/^\d+$/.test(tokens[1] ?? "")) {
          const n = Number(tokens[1]);
          if (n >= 60 && n <= 604800) ttl = n;
          i = 2;
        }
        if ((tokens[i] ?? "").toUpperCase() === "IN") i += 1;
        if (!isType(tokens[i])) throw new AppError("dns_record_invalid", `unknown type ${tokens[i] ?? ""}`);
        type = tokens[i]!.toUpperCase() as DnsType;
        const rest = tokens.slice(i + 1);
        if ((type === "MX" || type === "SRV") && rest.length > 1 && /^\d+$/.test(rest.at(-1)!)) {
          priority = Number(rest.at(-1));
          content = rest.slice(0, -1).join(" ");
        } else {
          content = rest.join(" ");
        }
      }
      if (!DNS_TYPES.includes(type)) throw new AppError("dns_record_invalid", `unknown type ${type}`);
      if (!content) throw new AppError("dns_record_invalid", "missing content");
      const norm = recordInputSchema.parse({
        type,
        name: normalizeName(name, zoneFqdn),
        content: content.trim(),
        ttl: Number.isFinite(ttl) && ttl >= 60 && ttl <= 604800 ? ttl : 3600,
        priority,
        disabled: false,
      });
      validateRecordContent(type, norm.content);
      records.push(norm);
    } catch (err) {
      errors.push({ line: idx + 1, message: err instanceof AppError ? err.message : "unparsable line" });
    }
  });
  return { records, errors };
}

export interface RecordRow {
  id: string;
  type: DnsType;
  name: string;
  content: string;
  ttl: number;
  priority: number | null;
  disabled: boolean;
}

export function createDnsService(db: DbLike, deps: { bus: EventBus; gateway: GatewayClient }) {
  const { gateway } = deps;

  async function zoneForUser(userId: string, fqdn: string) {
    const { domains } = await import("../../db/schema");
    const [domain] = await db.select().from(domains).where(eq(domains.fqdn, fqdn.toLowerCase())).limit(1);
    if (!domain || domain.userId !== userId) throw new AppError("dns_zone_not_found", "zone not found");
    const [zone] = await db.select().from(dnsZones).where(eq(dnsZones.domainId, domain.id)).limit(1);
    if (!zone) throw new AppError("dns_zone_not_found", "zone not found");
    return zone;
  }

  return {
    zoneForUser,

    async listRecords(userId: string, fqdn: string): Promise<RecordRow[]> {
      const zone = await zoneForUser(userId, fqdn);
      const rows = await db.select().from(dnsRecords).where(eq(dnsRecords.zoneId, zone.id)).orderBy(asc(dnsRecords.name));
      return rows.map((r) => ({ id: r.id, type: r.type as DnsType, name: r.name, content: r.content, ttl: r.ttl, priority: r.priority, disabled: r.disabled }));
    },

    async addRecord(userId: string, fqdn: string, input: z.infer<typeof recordInputSchema>): Promise<RecordRow> {
      const zone = await zoneForUser(userId, fqdn);
      if (zone.suspended) throw new AppError("dns_zone_suspended", "zone suspended");
      const name = normalizeName(input.name, fqdn);
      if (input.type === "CNAME" && name === fqdn) throw new AppError("dns_record_invalid", "CNAME forbidden at apex");
      if (input.type === "NS" && name === fqdn) throw new AppError("dns_apex_ns_forbidden", "apex NS is registry-managed");
      validateRecordContent(input.type, input.content);
      const [row] = await db
        .insert(dnsRecords)
        .values({
          id: newId("rec"),
          zoneId: zone.id,
          type: input.type,
          name,
          content: input.content,
          ttl: input.ttl,
          priority: input.priority ?? null,
          disabled: input.disabled,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
        .returning();
      return { id: row!.id, type: row!.type as DnsType, name: row!.name, content: row!.content, ttl: row!.ttl, priority: row!.priority, disabled: row!.disabled };
    },

    async updateRecord(userId: string, fqdn: string, recordId: string, input: Partial<z.infer<typeof recordInputSchema>>): Promise<void> {
      const zone = await zoneForUser(userId, fqdn);
      if (input.content && input.type) validateRecordContent(input.type, input.content);
      const [row] = await db
        .update(dnsRecords)
        .set({
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.ttl !== undefined ? { ttl: input.ttl } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.disabled !== undefined ? { disabled: input.disabled } : {}),
          updatedAt: Date.now(),
        })
        .where(and(eq(dnsRecords.id, recordId), eq(dnsRecords.zoneId, zone.id)))
        .returning();
      if (!row) throw new AppError("not_found", "record not found");
    },

    async deleteRecord(userId: string, fqdn: string, recordId: string): Promise<void> {
      const zone = await zoneForUser(userId, fqdn);
      const [row] = await db.delete(dnsRecords).where(and(eq(dnsRecords.id, recordId), eq(dnsRecords.zoneId, zone.id))).returning();
      if (!row) throw new AppError("not_found", "record not found");
    },

    /** Batch import (merge/replace) + one-shot desired-state submission. */
    async applyRecords(userId: string, fqdn: string, mode: "merge" | "replace", records: z.infer<typeof recordInputSchema>[]): Promise<{ applied: number }> {
      const zone = await zoneForUser(userId, fqdn);
      if (zone.suspended) throw new AppError("dns_zone_suspended", "zone suspended");
      if (records.length > 500) throw new AppError("dns_batch_invalid", "more than 500 records per run");
      if (mode === "replace") await db.delete(dnsRecords).where(eq(dnsRecords.zoneId, zone.id));
      for (const r of records) {
        const name = normalizeName(r.name, fqdn);
        if (r.type === "CNAME" && name === fqdn) throw new AppError("dns_record_invalid", "CNAME forbidden at apex");
        if (r.type === "NS" && name === fqdn) throw new AppError("dns_apex_ns_forbidden", "apex NS is registry-managed");
        validateRecordContent(r.type, r.content);
      }
      for (const r of records) {
        await db.insert(dnsRecords).values({
          id: newId("rec"),
          zoneId: zone.id,
          type: r.type,
          name: normalizeName(r.name, fqdn),
          content: r.content,
          ttl: r.ttl,
          priority: r.priority ?? null,
          disabled: r.disabled,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
      const live = await db.select().from(dnsRecords).where(eq(dnsRecords.zoneId, zone.id));
      const wire: GatewayRecord[] = live
        .filter((r) => !r.disabled)
        .map((r) => ({ type: r.type as DnsType, name: r.name, content: r.content, ttl: r.ttl, priority: r.priority ?? undefined }));
      const res = await gateway.recordsApply(fqdn, wire);
      deps.bus.emit("dns.records.applied", { fqdn, userId, applied: res.applied });
      return { applied: res.applied };
    },

    /** Dedicated NS panel read: apex NS mirror (registry-authoritative). */
    async apexNs(userId: string, fqdn: string): Promise<{ nameservers: string[] }> {
      const zone = await zoneForUser(userId, fqdn);
      const rows = await db
        .select()
        .from(dnsRecords)
        .where(and(eq(dnsRecords.zoneId, zone.id), eq(dnsRecords.type, "NS")));
      const apex = rows.filter((r) => r.name === fqdn).map((r) => r.content);
      return { nameservers: apex };
    },

    async setDnssec(userId: string, fqdn: string, enabled: boolean): Promise<{ ok: true }> {
      const zone = await zoneForUser(userId, fqdn);
      await gateway.zoneDnssecSet(fqdn, enabled);
      await db.update(dnsZones).set({ dnssec: enabled, updatedAt: Date.now() }).where(eq(dnsZones.id, zone.id));
      return { ok: true };
    },

    /** Zone status polling (docs/PLAN.md §2.2 zone.status). */
    async pollZoneStatus(userId: string, fqdn: string): Promise<{ syncStatus: string; suspended: boolean }> {
      const zone = await zoneForUser(userId, fqdn);
      const res = await gateway.zoneStatus(fqdn);
      const syncStatus = typeof res.status === "string" ? res.status : zone.syncStatus;
      const suspended = res.suspended === true;
      if (syncStatus !== zone.syncStatus || suspended !== zone.suspended) {
        await db.update(dnsZones).set({ syncStatus: syncStatus as "pending" | "syncing" | "synced" | "failed", suspended, updatedAt: Date.now() }).where(eq(dnsZones.id, zone.id));
        deps.bus.emit("dns.zone.status.changed", { fqdn, userId, syncStatus, suspended, reason: null });
      }
      return { syncStatus, suspended };
    },

    /** Webhook-driven zone status application (dns.zone.status). */
    async applyZoneStatus(fqdn: string, status: string, suspended: boolean, reason: string | null): Promise<void> {
      const [zone] = await db.select().from(dnsZones).where(eq(dnsZones.fqdn, fqdn.toLowerCase())).limit(1);
      if (!zone) return;
      await db
        .update(dnsZones)
        .set({ syncStatus: status as "pending" | "syncing" | "synced" | "failed", suspended, suspendReason: reason, updatedAt: Date.now() })
        .where(eq(dnsZones.id, zone.id));
    },

    /** BIND zone-file export (docs/PLAN.md §2.2): disabled records are commented out. */
    async exportZoneFile(userId: string, fqdn: string): Promise<string> {
      const zone = await zoneForUser(userId, fqdn);
      const rows = await db.select().from(dnsRecords).where(eq(dnsRecords.zoneId, zone.id)).orderBy(asc(dnsRecords.name));
      const lines = [`; zone file export for ${zone.fqdn} — generated ${new Date().toISOString()}`];
      for (const r of rows) {
        const line = `${r.name}\t${r.ttl}\tIN\t${r.type}\t${r.priority !== null && (r.type === "MX" || r.type === "SRV") ? `${r.priority} ` : ""}${r.content}`;
        lines.push(r.disabled ? `; disabled: ${line}` : line);
      }
      return lines.join("\n") + "\n";
    },

    /** Bulk enable/disable/delete of selected records (docs/PLAN.md §3-1); re-applies desired state. */
    async bulkRecords(userId: string, fqdn: string, action: "enable" | "disable" | "delete", ids: string[]): Promise<{ affected: number }> {
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500) throw new AppError("dns_batch_invalid", "ids must be a non-empty list (≤500)");
      const zone = await zoneForUser(userId, fqdn);
      if (zone.suspended) throw new AppError("dns_zone_suspended", "zone suspended");
      let affected = 0;
      for (const id of ids) {
        if (action === "delete") {
          const res = await db.delete(dnsRecords).where(and(eq(dnsRecords.id, id), eq(dnsRecords.zoneId, zone.id))).returning();
          affected += res.length;
        } else {
          const res = await db
            .update(dnsRecords)
            .set({ disabled: action === "disable", updatedAt: Date.now() })
            .where(and(eq(dnsRecords.id, id), eq(dnsRecords.zoneId, zone.id)))
            .returning();
          affected += res.length;
        }
      }
      if (affected > 0 && action !== "disable") {
        // desired state changed → converge the registry view
        const live = await db.select().from(dnsRecords).where(eq(dnsRecords.zoneId, zone.id));
        const wire: GatewayRecord[] = live
          .filter((r) => !r.disabled)
          .map((r) => ({ type: r.type as DnsType, name: r.name, content: r.content, ttl: r.ttl, priority: r.priority ?? undefined }));
        await gateway.recordsApply(fqdn, wire);
      }
      deps.bus.emit("dns.records.bulk", { fqdn, userId, action, affected });
      return { affected };
    },
  };
}

export type DnsService = ReturnType<typeof createDnsService>;
