/**
 * modules/abuse — public abuse reports: anti-enumeration (identical response
 * whether the fqdn exists or not, docs/PLAN.md §5), ticket number + lookup
 * code shown in-site, two-factor status queries (ticket + lookup_code), and
 * webhook-driven status sync (abuse.update → registry resolution).
 */

import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { abuseReports } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { newId, newLookupCode } from "../../helpers/id";
import { sha256Hex } from "../../helpers/hmac";
import type { DbLike } from "../../core/db";
import type { EventBus } from "../../core/events/bus";
import type { GatewayClient } from "../gateway/client";
import type { AuditService } from "../audit/service";

export const CATEGORIES = ["spam", "malware", "phishing", "illegal_content", "trademark", "other"] as const;

export const abuseReportSchema = z.object({
  fqdn: z.string().trim().min(3).max(253),
  categories: z.array(z.enum(CATEGORIES)).min(1).max(3),
  description: z.string().trim().min(20).max(2000),
  evidenceUrls: z.array(z.string().url().refine((u) => u.startsWith("https://"))).max(5).optional(),
  email: z.string().trim().email().max(320),
  turnstileToken: z.string().optional(),
});

export const abuseStatusSchema = z.object({
  ticket: z.string().trim().min(8).max(64),
  lookupCode: z.string().trim().min(8).max(64),
});

export interface AbuseRow {
  id: string;
  lookupCodeHash: string;
  fqdn: string;
  categories: string[];
  description: string;
  status: "open" | "investigating" | "resolved" | "rejected";
  handlingNote: string | null;
  createdAt: number;
}

export function createAbuseService(db: DbLike, deps: { bus: EventBus; gateway: GatewayClient; audit: AuditService; turnstileVerifier: { verify(token: string | undefined, ip: string | null): Promise<boolean> } }) {
  const { bus, gateway, audit } = deps;

  return {
    /**
     * Submit (public): Turnstile-gated, anti-enumeration — validation errors
     * for unknown fqdns are indistinguishable (the registry enforces the same
     * property; we surface its error verbatim via the gateway).
     */
    async submit(input: z.infer<typeof abuseReportSchema>, reporterIp: string | null): Promise<{ ticketId: string; lookupCode: string }> {
      const verifier = deps.turnstileVerifier;
      const human = await verifier.verify(input.turnstileToken, reporterIp);
      if (!human) throw new AppError("turnstile_failed", "captcha verification failed");
      const ticketId = newId("ab");
      const lookupCode = newLookupCode();
      const gw = await gateway.abuseReport({
        fqdn: input.fqdn,
        categories: input.categories,
        description: input.description,
        evidenceUrls: input.evidenceUrls,
        email: input.email,
        portalTicketId: ticketId,
      });
      await db.insert(abuseReports).values({
        id: ticketId,
        lookupCode: await sha256Hex(lookupCode), // second factor stored hashed (data minimization)
        fqdn: input.fqdn.toLowerCase(),
        categories: JSON.stringify(input.categories),
        description: input.description,
        evidenceUrls: JSON.stringify(input.evidenceUrls ?? []),
        status: "open",
        reporterIpHash: reporterIp ? await sha256Hex(reporterIp) : null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      bus.emit("abuse.reported", { reportId: ticketId, fqdn: input.fqdn, categories: input.categories });
      await audit.record({ actorId: null, action: "abuse.reported", targetType: "abuse", targetId: ticketId, diff: { registryTicket: gw.reportId } });
      return { ticketId, lookupCode };
    },

    /** Two-factor status query (ticket + lookup_code); limited projection. */
    async status(input: z.infer<typeof abuseStatusSchema>): Promise<Omit<AbuseRow, "lookupCodeHash"> | null> {
      const [row] = await db.select().from(abuseReports).where(eq(abuseReports.id, input.ticket)).limit(1);
      if (!row) return null;
      const codeHash = await sha256Hex(input.lookupCode);
      if (row.lookupCode !== codeHash) return null;
      return {
        id: row.id,
        fqdn: row.fqdn,
        categories: JSON.parse(row.categories) as string[],
        description: row.description,
        status: row.status as AbuseRow["status"],
        handlingNote: row.handlingNote,
        createdAt: row.createdAt,
      };
    },

    /** Registry-authoritative ticket status (abuse.update webhook mirror). */
    async applyRegistryStatus(reportId: string, status: string, handlingNote: string | null): Promise<void> {
      await db
        .update(abuseReports)
        .set({ status: status as AbuseRow["status"], handlingNote, updatedAt: Date.now() })
        .where(eq(abuseReports.id, reportId));
    },

    /** Admin surface list. */
    async list(status?: string, limit = 100): Promise<AbuseRow[]> {
      const rows = await db
        .select()
        .from(abuseReports)
        .where(status ? eq(abuseReports.status, status as AbuseRow["status"]) : undefined)
        .orderBy(desc(abuseReports.createdAt))
        .limit(Math.min(limit, 200));
      return rows.map((r) => ({
        id: r.id,
        lookupCodeHash: r.lookupCode,
        fqdn: r.fqdn,
        categories: JSON.parse(r.categories) as string[],
        description: r.description,
        status: r.status as AbuseRow["status"],
        handlingNote: r.handlingNote,
        createdAt: r.createdAt,
      }));
    },

    /** Admin follow-up note. */
    async addNote(actorId: string, reportId: string, note: string): Promise<void> {
      const [row] = await db
        .update(abuseReports)
        .set({ handlingNote: note.slice(0, 2000), updatedAt: Date.now() })
        .where(eq(abuseReports.id, reportId))
        .returning();
      if (!row) throw new AppError("abuse_not_found", "report not found");
      await audit.record({ actorId, action: "abuse.notated", targetType: "abuse", targetId: reportId });
    },
  };
}

export type AbuseService = ReturnType<typeof createAbuseService>;
