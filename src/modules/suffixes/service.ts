/**
 * modules/suffixes — eTLD single source: gateway suffix.catalog mirror
 * (cron sync + availability fallback), the portal's own price tiers (the
 * portal is price-authoritative, docs/PLAN.md §9.1), per-user caps and the
 * reserved-label list validated before ordering.
 */

import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { suffixes, reservedLabels } from "../../db/schema";
import { AppError } from "../../core/exceptions";
import type { DbLike } from "../../core/db";
import { Cache, cacheKey } from "../../core/cache";
import { newId } from "../../helpers/id";
import type { GatewayClient } from "../gateway/client";

export const priceTierSchema = z.object({ years: z.number().int().min(1).max(10), price: z.number().int().min(0) });
export const premiumTierSchema = z.object({ maxLen: z.number().int().min(1).max(63), price: z.number().int().min(0) });

export interface SuffixRow {
  id: string;
  etld: string;
  enabled: boolean;
  minLabelLength: number;
  maxLabelLength: number;
  priceTiers: { years: number; price: number }[];
  premiumPriceTiers: { maxLen: number; price: number }[];
  minYears: number;
  maxYears: number;
  perUserCap: number | null;
  idnRegistrationEnabled: boolean;
  idnRegistrationResolution: boolean;
  dnssecEnabled: boolean;
  registryExpiresAt: number | null;
}

export function createSuffixesService(db: DbLike, gateway: GatewayClient, cache: Cache) {
  return {
    async listAll(): Promise<SuffixRow[]> {
      const rows = await db.select().from(suffixes).orderBy(asc(suffixes.etld));
      return rows.map(mapSuffix);
    },

    async listEnabled(): Promise<SuffixRow[]> {
      return (await this.listAll()).filter((s) => s.enabled);
    },

    async byEtld(etld: string): Promise<SuffixRow | null> {
      const [row] = await db.select().from(suffixes).where(eq(suffixes.etld, etld.toLowerCase())).limit(1);
      return row ? mapSuffix(row) : null;
    },

    /** Availability probe with short KV cache (docs/PLAN.md §2.1). */
    async availability(etld: string, label: string, cacheSeconds: number): Promise<{ available: boolean; reason: string | null; labelUnicode: string; fqdnUnicode: string; premium: boolean }> {
      const key = cacheKey("suffixes", "availability", `${etld}/${label}`);
      return cache.getOrSet(key, cacheSeconds, async () => {
        const res = await gateway.availability(label, etld);
        if (!res.available) await cache.putJson(key, res, cacheSeconds);
        return res;
      });
    },

    /**
     * Cron sync from `suffix.catalog` (24h, docs/PLAN.md §9.2-1): upsert
     * gateway projections without touching the portal-authoritative pricing
     * columns (price_tiers / premium_price_tiers / per_user_cap / min-max years).
     */
    async syncFromCatalog(): Promise<{ upserted: number; disabled: number }> {
      const catalog = await gateway.suffixCatalog();
      let upserted = 0;
      let disabled = 0;
      const known = new Set<string>();
      for (const s of catalog.suffixes) {
        const etld = s.suffix.toLowerCase();
        known.add(etld);
        const existing = await this.byEtld(etld);
        if (!existing) {
          await db.insert(suffixes).values({
            id: newId("sfx"),
            etld,
            enabled: s.enabled,
            minLabelLength: s.minLabelLength,
            maxLabelLength: s.maxLabelLength,
            priceTiers: JSON.stringify([]),
            premiumPriceTiers: JSON.stringify([]),
            idnRegistrationEnabled: s.idnRegistrationEnabled,
            idnRegistrationResolution: s.idnRegistrationResolution,
            dnssecEnabled: s.dnssecEnabled,
            registryExpiresAt: s.registryExpiresAt ? Date.parse(s.registryExpiresAt) : null,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
        } else {
          await db
            .update(suffixes)
            .set({
              minLabelLength: s.minLabelLength,
              maxLabelLength: s.maxLabelLength,
              idnRegistrationEnabled: s.idnRegistrationEnabled,
              idnRegistrationResolution: s.idnRegistrationResolution,
              dnssecEnabled: s.dnssecEnabled,
              registryExpiresAt: s.registryExpiresAt ? Date.parse(s.registryExpiresAt) : null,
              updatedAt: Date.now(),
            })
            .where(eq(suffixes.id, existing.id));
          if (!s.enabled && existing.enabled) {
            await db.update(suffixes).set({ enabled: false, updatedAt: Date.now() }).where(eq(suffixes.id, existing.id));
            disabled += 1;
          }
        }
        upserted += 1;
      }
      await cache.delete(cacheKey("suffixes", "catalog", "all"));
      return { upserted, disabled };
    },

    async upsertPriceTiers(etld: string, tiers: { years: number; price: number }[]): Promise<void> {
      await db.update(suffixes).set({ priceTiers: JSON.stringify(tiers), updatedAt: Date.now() }).where(eq(suffixes.etld, etld));
    },

    /** Admin enable/disable switch (catalog sync preserves it via the enabled∧¬adminDisabled projection). */
    async setEnabled(etld: string, enabled: boolean): Promise<void> {
      await db.update(suffixes).set({ enabled, updatedAt: Date.now() }).where(eq(suffixes.etld, etld.toLowerCase()));
      await cache.delete(cacheKey("suffixes", "catalog", "all"));
    },

    async upsertPremiumTiers(etld: string, tiers: { maxLen: number; price: number }[]): Promise<void> {
      await db.update(suffixes).set({ premiumPriceTiers: JSON.stringify(tiers), updatedAt: Date.now() }).where(eq(suffixes.etld, etld));
    },

    async setPerUserCap(etld: string, cap: number | null): Promise<void> {
      await db.update(suffixes).set({ perUserCap: cap, updatedAt: Date.now() }).where(eq(suffixes.etld, etld));
    },

    /** 1-year price for a label (premium tier overrides by unicode length). */
    async priceFor(etld: string, labelUnicode: string): Promise<{ price: number; premium: boolean }> {
      const s = await this.byEtld(etld);
      if (!s) throw new AppError("suffix_not_found", `suffix ${etld} not registered`);
      const len = [...labelUnicode].length;
      const premium = s.premiumPriceTiers.find((t) => len <= t.maxLen);
      if (premium) return { price: premium.price, premium: true };
      const oneYear = s.priceTiers.find((t) => t.years === 1);
      if (!oneYear) throw new AppError("domain_not_orderable", `suffix ${etld} has no 1-year price configured`);
      return { price: oneYear.price, premium: false };
    },

    /* --------------------------- reserved labels --------------------------- */

    async addReserved(label: string, etld: string | null, reason: string): Promise<void> {
      await db
        .insert(reservedLabels)
        .values({ id: newId("rsv"), label: label.toLowerCase(), etld: etld?.toLowerCase() ?? null, reason, createdAt: Date.now() })
        .onConflictDoNothing();
    },

    async removeReserved(label: string, etld: string | null): Promise<void> {
      await db.delete(reservedLabels).where(and(eq(reservedLabels.label, label.toLowerCase()), etld === null ? sql`${reservedLabels.etld} IS NULL` : eq(reservedLabels.etld, etld.toLowerCase())));
    },

    async isReserved(label: string, etld: string): Promise<boolean> {
      const [row] = await db
        .select({ id: reservedLabels.id })
        .from(reservedLabels)
        .where(and(eq(reservedLabels.label, label.toLowerCase()), sql`(${reservedLabels.etld} IS NULL OR ${reservedLabels.etld} = ${etld.toLowerCase()})`))
        .limit(1);
      return Boolean(row);
    },
  };
}

export type SuffixesService = ReturnType<typeof createSuffixesService>;

type SuffixDbRow = typeof suffixes.$inferSelect;

function mapSuffix(r: SuffixDbRow): SuffixRow {
  return {
    id: r.id,
    etld: r.etld,
    enabled: r.enabled,
    minLabelLength: r.minLabelLength,
    maxLabelLength: r.maxLabelLength,
    priceTiers: JSON.parse(r.priceTiers) as { years: number; price: number }[],
    premiumPriceTiers: JSON.parse(r.premiumPriceTiers) as { maxLen: number; price: number }[],
    minYears: r.minYears,
    maxYears: r.maxYears,
    perUserCap: r.perUserCap,
    idnRegistrationEnabled: r.idnRegistrationEnabled,
    idnRegistrationResolution: r.idnRegistrationResolution,
    dnssecEnabled: r.dnssecEnabled,
    registryExpiresAt: r.registryExpiresAt,
  };
}
