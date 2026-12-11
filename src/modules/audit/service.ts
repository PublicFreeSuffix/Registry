/**
 * modules/audit — append-only audit log (AGENTS.md invariant #8): every admin
 * action and points adjustment lands here with actor/action/target/reason.
 * No update/delete paths exist by design.
 */

import { and, desc, eq, sql } from "drizzle-orm";
import { auditLogs } from "../../db/schema";
import { newId } from "../../helpers/id";
import { encodeCursor, decodeCursor } from "../../core/db";
import type { DbLike } from "../../core/db";

export interface AuditEntryInput {
  actorId: string | null;
  actorIp?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  diff?: Record<string, unknown> | null;
}

export interface AuditService {
  record(entry: AuditEntryInput): Promise<void>;
  list(opts: { targetType?: string; targetId?: string; cursor?: string; limit?: number }): Promise<{ items: AuditEntry[]; nextCursor: string | null }>;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  diff: Record<string, unknown> | null;
  createdAt: number;
}

export function createAuditService(db: DbLike): AuditService {
  return {
    async record(entry) {
      await db.insert(auditLogs).values({
        id: newId("aud"),
        actorId: entry.actorId,
        actorIp: entry.actorIp ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        diff: entry.diff ? JSON.stringify(entry.diff) : null,
        createdAt: Date.now(),
      });
    },

    async list({ targetType, targetId, cursor, limit = 50 }) {
      const cur = decodeCursor(cursor);
      const PAGE = Math.min(Math.max(limit, 1), 100);
      const where = [
        targetType ? eq(auditLogs.targetType, targetType) : undefined,
        targetId ? eq(auditLogs.targetId, targetId) : undefined,
        cur ? sql`(${auditLogs.createdAt}, ${auditLogs.id}) < (${cur[0]}, ${cur[1]})` : undefined,
      ].filter(Boolean);
      const rows = await db
        .select()
        .from(auditLogs)
        .where(where.length ? and(...where) : undefined)
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(PAGE + 1);
      const hasMore = rows.length > PAGE;
      const page = rows.slice(0, PAGE);
      return {
        items: page.map((r) => ({
          id: r.id,
          actorId: r.actorId,
          action: r.action,
          targetType: r.targetType,
          targetId: r.targetId,
          diff: r.diff ? (JSON.parse(r.diff) as Record<string, unknown>) : null,
          createdAt: r.createdAt,
        })),
        nextCursor: hasMore && page.length > 0 ? encodeCursor(page[page.length - 1]!.createdAt, page[page.length - 1]!.id) : null,
      };
    },
  };
}
