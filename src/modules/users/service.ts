/**
 * modules/users — user profile / ban status. Cross-module reactions (ban
 * cascade) are emitted as events; this module owns the users table only.
 */

import { and, eq, sql } from "drizzle-orm";
import { users, domains } from "../../db/schema";
import { AppError, ErrorCode } from "../../core/exceptions";
import type { DbLike } from "../../core/db";
import { newId } from "../../helpers/id";

export interface UserRow {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin" | "super_admin";
  status: "active" | "banned" | "deleted";
  banReason: string | null;
  createdAt: number;
}

export type CreateUserInput = { email: string; displayName: string; signupSource?: string; role?: "user" | "admin" | "super_admin" };

export function createUsersService(db: DbLike) {
  return {
    async findByEmail(email: string): Promise<UserRow | null> {
      const [row] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
      return row ? mapUser(row) : null;
    },

    async findById(id: string): Promise<UserRow | null> {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return row ? mapUser(row) : null;
    },

    async create(input: CreateUserInput): Promise<UserRow> {
      const [row] = await db
        .insert(users)
        .values({
          id: newId("usr"),
          email: input.email.toLowerCase(),
          displayName: input.displayName.slice(0, 80),
          role: input.role ?? "user",
          status: "active",
          signupSource: input.signupSource ?? "invite",
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
        .returning();
      return mapUser(row!);
    },

    async setBanStatus(userId: string, status: "banned" | "active", reason?: string): Promise<UserRow> {
      const [row] = await db
        .update(users)
        .set({
          status,
          banReason: status === "banned" ? (reason ?? "violation") : null,
          updatedAt: Date.now(),
        })
        .where(and(eq(users.id, userId), sql`${users.status} <> 'deleted'`))
        .returning();
      if (!row) throw new AppError("not_found", "user not found or deleted");
      return mapUser(row);
    },

    /** decommission precondition (docs/PLAN.md §2.2): zero domains held. */
    async countDomains(userId: string): Promise<number> {
      const [row] = await db
        .select({ n: sql<number>`count(*)` })
        .from(domains)
        .where(and(eq(domains.userId, userId), sql`${domains.status} <> 'released'`));
      return Number(row?.n ?? 0);
    },

    async markDeleted(userId: string): Promise<void> {
      const [row] = await db
        .update(users)
        .set({
          status: "deleted",
          displayName: "deleted user",
          email: sql<string>`('deleted+' || ${users.id} || '@local.invalid')`,
          updatedAt: Date.now(),
        })
        .where(and(eq(users.id, userId), eq(users.status, "active")))
        .returning();
      if (!row) throw new AppError("user_not_deletable", "user not active");
    },

    async count(): Promise<number> {
      const [row] = await db.select({ n: sql<number>`count(*)` }).from(users);
      return Number(row?.n ?? 0);
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;

type UserDbRow = typeof users.$inferSelect;

function mapUser(r: UserDbRow): UserRow {
  return {
    id: r.id,
    email: r.email,
    displayName: r.displayName,
    role: r.role as UserRow["role"],
    status: r.status as UserRow["status"],
    banReason: r.banReason,
    createdAt: r.createdAt,
  };
}

// silence unused import warning for ErrorCode re-export surface
export { ErrorCode };
