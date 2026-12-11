/**
 * modules/auth/sessions — session lifecycle (HttpOnly cookie + D1 table +
 * revocation). Tokens are stored hashed only (docs/PLAN.md §6); dual-window
 * expiry (absolute + idle) per docs/PLAN.md §2.2.
 */

import { and, eq, gt } from "drizzle-orm";
import { sessions } from "../../db/schema";
import type { DbLike } from "../../core/db";
import { newId, randomToken } from "../../helpers/id";
import { hashSessionToken, SESSION_ABSOLUTE_MS, SESSION_IDLE_MS } from "../../core/kernel";

export interface SessionInfo {
  token: string;
  expiresAt: number;
}

export function createSessionsService(db: DbLike) {
  return {
    async create(userId: string): Promise<SessionInfo> {
      const token = randomToken(48);
      const now = Date.now();
      await db.insert(sessions).values({
        id: newId("ses"),
        userId,
        tokenHash: await hashSessionToken(token),
        createdAt: now,
        lastSeen: now,
        expiresAt: now + SESSION_ABSOLUTE_MS,
        idleExpiresAt: now + SESSION_IDLE_MS,
      });
      return { token, expiresAt: now + SESSION_ABSOLUTE_MS };
    },

    /** Validate + touch idle window. Returns userId or null (invalid/expired). */
    async resolve(token: string | null): Promise<string | null> {
      if (!token) return null;
      const tokenHash = await hashSessionToken(token);
      const now = Date.now();
      const [row] = await db
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.tokenHash, tokenHash),
            gt(sessions.expiresAt, now),
            gt(sessions.idleExpiresAt, now),
          ),
        )
        .limit(1);
      if (!row) return null;
      await db
        .update(sessions)
        .set({ lastSeen: now, idleExpiresAt: now + SESSION_IDLE_MS })
        .where(eq(sessions.id, row.id));
      return row.userId;
    },

    async revokeByToken(token: string): Promise<void> {
      const tokenHash = await hashSessionToken(token);
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    },

    async revokeAllForUser(userId: string): Promise<void> {
      await db.delete(sessions).where(eq(sessions.userId, userId));
    },

    async listForUser(userId: string): Promise<{ id: string; createdAt: number; lastSeen: number; expiresAt: number }[]> {
      const now = Date.now();
      const rows = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)))
        .limit(100);
      return rows.map((r) => ({ id: r.id, createdAt: r.createdAt, lastSeen: r.lastSeen, expiresAt: r.expiresAt }));
    },

    async revokeById(userId: string, sessionId: string): Promise<void> {
      await db.delete(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
    },
  };
}

export type SessionsService = ReturnType<typeof createSessionsService>;
