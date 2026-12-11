/** routes/public — visitor API surface (docs/PLAN.md §2.1): availability, suffixes, WHOIS, abuse. Page rendering lives in the Next.js app layer. */

import type { App } from "../core/kernel";
import { rateLimit } from "../core/kernel";
import { ok } from "../core/response";
import { AppError } from "../core/exceptions";
import { abuseReportSchema, abuseStatusSchema } from "../modules/abuse/service";
import { domainSearchSchema } from "../modules/domains/service";
import { LABEL_RE } from "../modules/domains/types";
import { SettingKeys } from "../modules/settings/service";
import { buildServices } from "../hono-app";
import { clientIp } from "../lib/client-ip";

export function mountPublicRoutes(app: App): void {
  /** Availability search (rate-limited; Turnstile layered per route group in production). */
  app.post("/api/public/availability", rateLimit("availability", 60, 60), async (c) => {
    const s = await buildServices(c.env);
    const input = domainSearchSchema.parse(await c.req.json());
    const suffix = await s.suffixes.byEtld(input.suffix);
    if (!suffix || !suffix.enabled) throw new AppError("suffix_disabled", "suffix not available");
    const label = input.query.toLowerCase();
    if (!LABEL_RE.test(label)) throw new AppError("domain_invalid_label", "label must be a valid LDH label");
    if (await s.suffixes.isReserved(label, suffix.etld)) return ok(c, { available: false, reason: "reserved", labelUnicode: label, fqdnUnicode: `${label}.${suffix.etld}`, premium: false });
    const cacheSeconds = Number((await s.settings.get(SettingKeys.availabilityCacheSeconds)) ?? 60);
    const res = await s.suffixes.availability(suffix.etld, label, cacheSeconds);
    return ok(c, res);
  });

  app.get("/api/public/suffixes", async (c) => {
    const s = await buildServices(c.env);
    const all = await s.suffixes.listAll();
    return ok(c, {
      suffixes: all.map((x) => ({
        etld: x.etld,
        enabled: x.enabled,
        priceTiers: x.priceTiers,
        premiumPriceTiers: x.premiumPriceTiers,
        minLabelLength: x.minLabelLength,
        maxLabelLength: x.maxLabelLength,
        minYears: x.minYears,
        maxYears: x.maxYears,
        perUserCap: x.perUserCap,
        idnRegistrationEnabled: x.idnRegistrationEnabled,
        dnssecEnabled: x.dnssecEnabled,
      })),
    });
  });

  /** WHOIS lookup + snapshot cache (versioned keys). */
  app.get("/api/public/whois/:q{.+}", rateLimit("whois", 30, 60), async (c) => {
    const s = await buildServices(c.env);
    const q = c.req.path.split("/api/public/whois/")[1] ?? "";
    const cacheSeconds = Number((await s.settings.get(SettingKeys.whoisCacheSeconds)) ?? 3600);
    const key = `whois:lookup:${q.toLowerCase()}:v1`;
    const data = await s.cache.getOrSet(key, cacheSeconds, () => s.gateway.whoisLookup(q));
    return ok(c, data);
  });

  app.post("/api/public/abuse", rateLimit("abuse", 10, 3600), async (c) => {
    const s = await buildServices(c.env);
    const input = abuseReportSchema.parse(await c.req.json());
    const ip = clientIp(c.req.raw.headers);
    const res = await s.abuse.submit(input, ip);
    return ok(c, res, 201);
  });

  app.post("/api/public/abuse/status", rateLimit("abuse-status", 30, 3600), async (c) => {
    const s = await buildServices(c.env);
    const input = abuseStatusSchema.parse(await c.req.json());
    return ok(c, await s.abuse.status(input)); // identical shape whether found or not (anti-enumeration)
  });

  /** GDPR consent audit trail: category decisions are stored hashed-free, minimal. */
  app.post("/api/public/consent", rateLimit("consent", 30, 3600), async (c) => {
    const s = await buildServices(c.env);
    const body = (await c.req.json()) as { preferences?: unknown; analytics?: unknown; ts?: unknown };
    if (typeof body.preferences !== "boolean" || typeof body.analytics !== "boolean") {
      throw new AppError("bad_request", "preferences/analytics booleans required");
    }
    await s.audit.record({
      actorId: null,
      action: "consent.set",
      targetType: "consent",
      targetId: "visitor",
      diff: { preferences: body.preferences, analytics: body.analytics, ip: clientIp(c.req.raw.headers) },
    });
    return ok(c, { recorded: true }, 201);
  });
}
