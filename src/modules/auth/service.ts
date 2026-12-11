/**
 * modules/auth/service — OAuth callback assembly: provider profile →
 * find-or-create user (invite hard gate on signup) → session issue. The
 * signup grant and invite consumption are cross-module reactions (events,
 * AGENTS.md invariant #1) wired in listeners.ts.
 */

import { and, eq } from "drizzle-orm";
import { oauthAccounts } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import { withTransaction, type DbLike } from "../../core/db";
import type { EventBus } from "../../core/events/bus";
import { newId } from "../../helpers/id";
import { createSessionsService, type SessionsService } from "./sessions";
import type { OAuthProfile } from "./oauth";
import type { InvitesService } from "../invites/service";
import type { UsersService } from "../users/service";
import type { AuditService } from "../audit/service";

export function createAuthService(db: DbLike, deps: { bus: EventBus; users: UsersService; invites: InvitesService; audit: AuditService }) {
  const { bus, users, invites, audit } = deps;
  const sessions: SessionsService = createSessionsService(db);

  return {
    sessions,

    /** Provider linkage lookup ((provider, provider_uid) unique index). */
    async findAccount(provider: string, providerUid: string): Promise<string | null> {
      const [row] = await db
        .select({ userId: oauthAccounts.userId })
        .from(oauthAccounts)
        .where(and(eq(oauthAccounts.provider, provider), eq(oauthAccounts.providerUid, providerUid)))
        .limit(1);
      return row ? row.userId : null;
    },

    /**
     * Login-or-signup: existing provider linkage → login; otherwise signup
     * requires a valid invite code (hard gate). Signup + linkage +
     * invite redemption are one transaction; rewards fire as events.
     */
    async loginOrSignup(profile: OAuthProfile, inviteCode: string | null): Promise<{ userId: string; created: boolean }> {
      const existing = await this.findAccount(profile.provider, profile.providerUid);
      if (existing) return { userId: existing, created: false };

      // first-run bootstrap: when no user exists yet, the first signup seeds
      // the super_admin and skips the invite gate (docs/PLAN.md §2.3 wizard)
      const isFirstUser = (await users.count()) === 0;
      if (!inviteCode && !isFirstUser) throw new AppError("invite_invalid", "an invite code is required for signup");
      return withTransaction(db, async () => {
        const byEmail = await users.findByEmail(profile.email);
        const user = byEmail
          ?? (await users.create({
            email: profile.email,
            displayName: profile.displayName,
            signupSource: isFirstUser ? "seeded_admin" : "invite",
            role: isFirstUser ? "super_admin" : "user",
          }));
        await db.insert(oauthAccounts).values({
          id: newId("oau"),
          userId: user.id,
          provider: profile.provider,
          providerUid: profile.providerUid,
          emailAtProvider: profile.email,
          createdAt: Date.now(),
        });
        // invite redemption is the signup hard gate (skipped only for the
        // first-run super_admin bootstrap); rewards fire as events
        const invite = inviteCode && !isFirstUser ? await invites.redeem(inviteCode) : null;
        bus.emit("user.registered", {
          userId: user.id,
          email: user.email,
          displayName: user.displayName,
          inviteCode: invite?.code,
          signupSource: isFirstUser ? "seeded_admin" : "invite",
        });
        if (invite) {
          bus.emit("invite.consumed", { inviteId: invite.id, code: invite.code, inviterId: invite.inviterId, newUserId: user.id });
        }
        await audit.record({ actorId: user.id, action: "user.registered", targetType: "user", targetId: user.id, diff: { provider: profile.provider } });
        return { userId: user.id, created: true };
      });
    },

    async getUserRole(userId: string): Promise<"user" | "admin" | "super_admin"> {
      const u = await users.findById(userId);
      return u?.role ?? "user";
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
