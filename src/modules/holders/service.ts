/**
 * modules/holders — holder (contact) profiles: CRUD + reference protection
 * (holders referenced by domains cannot be deleted, docs/PLAN.md §2.2) +
 * default holder selection.
 */

import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { contacts, domains } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import type { DbLike } from "../../core/db";
import { newId } from "../../helpers/id";

/** Holder fields shared with the register/rebind contact shape. */
export const holderFieldsSchema = z.object({
  label: z.string().trim().min(1).max(80),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(320),
  country: z.string().trim().length(2),
  city: z.string().trim().min(1).max(120),
  address1: z.string().trim().max(200).optional(),
  address2: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  fax: z.string().trim().max(40).optional(),
});

export const holderCreateSchema = holderFieldsSchema.extend({ isDefault: z.boolean().optional() });

export interface HolderRow {
  id: string;
  label: string;
  firstName: string;
  lastName: string;
  email: string;
  country: string;
  city: string;
  address1: string | null;
  address2: string | null;
  phone: string | null;
  isDefault: boolean;
  createdAt: number;
}

export function createHoldersService(db: DbLike) {
  return {
    async listForUser(userId: string): Promise<HolderRow[]> {
      const rows = await db.select().from(contacts).where(eq(contacts.userId, userId)).orderBy(asc(contacts.createdAt));
      return rows.map(mapHolder);
    },

    async byId(userId: string, id: string): Promise<HolderRow | null> {
      const [row] = await db.select().from(contacts).where(and(eq(contacts.id, id), eq(contacts.userId, userId))).limit(1);
      return row ? mapHolder(row) : null;
    },

    async defaultFor(userId: string): Promise<HolderRow | null> {
      const [row] = await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.userId, userId), eq(contacts.isDefault, true)))
        .limit(1);
      return row ? mapHolder(row) : null;
    },

    async create(userId: string, input: z.infer<typeof holderCreateSchema>): Promise<HolderRow> {
      await assertLabelFree(db, userId, input.label, null);
      const isDefault = input.isDefault ?? (await this.listForUser(userId)).length === 0;
      if (isDefault) await db.update(contacts).set({ isDefault: false, updatedAt: Date.now() }).where(eq(contacts.userId, userId));
      const [row] = await db
        .insert(contacts)
        .values({
          id: newId("ctc"),
          userId,
          label: input.label,
          firstName: input.firstName,
          lastName: input.lastName,
          email: input.email.toLowerCase(),
          country: input.country.toUpperCase(),
          city: input.city,
          address1: input.address1 ?? null,
          address2: input.address2 ?? null,
          phone: input.phone ?? null,
          fax: input.fax ?? null,
          isDefault,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        })
        .returning();
      return mapHolder(row!);
    },

    async update(userId: string, id: string, input: Partial<z.infer<typeof holderFieldsSchema>>): Promise<HolderRow> {
      if (input.label !== undefined) await assertLabelFree(db, userId, input.label, id);
      const [row] = await db
        .update(contacts)
        .set({
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
          ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
          ...(input.email !== undefined ? { email: input.email.toLowerCase() } : {}),
          ...(input.country !== undefined ? { country: input.country.toUpperCase() } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.address1 !== undefined ? { address1: input.address1 } : {}),
          ...(input.address2 !== undefined ? { address2: input.address2 } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
          updatedAt: Date.now(),
        })
        .where(and(eq(contacts.id, id), eq(contacts.userId, userId)))
        .returning();
      if (!row) throw new AppError("not_found", "holder not found");
      return mapHolder(row);
    },

    /** Reference protection: referenced holders cannot be deleted. */
    async delete(userId: string, id: string): Promise<void> {
      const [ref] = await db
        .select({ n: sql<number>`count(*)` })
        .from(domains)
        .where(and(eq(domains.holderId, id), eq(domains.userId, userId), sql`${domains.status} <> 'released'`));
      if (Number(ref?.n ?? 0) > 0) throw new AppError("holder_referenced", "holder is referenced by domains");
      const [row] = await db.delete(contacts).where(and(eq(contacts.id, id), eq(contacts.userId, userId))).returning();
      if (!row) throw new AppError("not_found", "holder not found");
    },

    async setDefault(userId: string, id: string): Promise<void> {
      await db.update(contacts).set({ isDefault: false, updatedAt: Date.now() }).where(eq(contacts.userId, userId));
      const [row] = await db
        .update(contacts)
        .set({ isDefault: true, updatedAt: Date.now() })
        .where(and(eq(contacts.id, id), eq(contacts.userId, userId)))
        .returning();
      if (!row) throw new AppError("not_found", "holder not found");
    },

    /** Gateway contact payload from a holder row (register/rebind wire shape). */
    toGatewayContact(h: HolderRow, address2?: string | null, phone?: string | null, fax?: string | null) {
      return {
        label: h.label,
        firstName: h.firstName,
        lastName: h.lastName,
        email: h.email,
        country: h.country,
        province: h.city, // the portal form maps province+city into city; registry requires both
        city: h.city,
        address1: h.address1 ?? undefined,
        address2: address2 ?? h.address2 ?? undefined,
        phone: phone ?? h.phone ?? undefined,
        fax: fax ?? undefined,
      };
    },
  };
}

export type HoldersService = ReturnType<typeof createHoldersService>;

/** Label uniqueness per user (docs/PLAN.md §5). */
async function assertLabelFree(db: DbLike, userId: string, label: string, exceptId: string | null): Promise<void> {
  const [row] = await db
    .select({ id: contacts.id })
    .from(contacts)
    .where(and(eq(contacts.userId, userId), sql`lower(${contacts.label}) = ${label.toLowerCase()}`))
    .limit(1);
  if (row && row.id !== exceptId) throw new AppError("holder_label_taken", `holder label "${label}" already in use`);
}

type ContactDbRow = typeof contacts.$inferSelect;

function mapHolder(r: ContactDbRow): HolderRow {
  return {
    id: r.id,
    label: r.label,
    firstName: r.firstName,
    lastName: r.lastName,
    email: r.email,
    country: r.country,
    city: r.city,
    address1: r.address1,
    address2: r.address2,
    phone: r.phone,
    isDefault: r.isDefault,
    createdAt: r.createdAt,
  };
}
