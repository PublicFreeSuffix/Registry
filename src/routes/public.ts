/** routes/public — visitor surface (docs/PLAN.md §2.1): landing data, availability search, WHOIS lookup, abuse. */

import type { App } from "../core/kernel";
import { requireUser, rateLimit } from "../core/kernel";
import { ok } from "../core/response";
import { AppError } from "../core/exceptions";
import { abuseReportSchema, abuseStatusSchema } from "../modules/abuse/service";
import { domainSearchSchema } from "../modules/domains/service";
import { LABEL_RE } from "../modules/domains/types";
import { SettingKeys } from "../modules/settings/service";
import { buildServices } from "../app";

export function mountPublicRoutes(app: App): void {
  app.get("/", async (c) => {
    const s = await buildServices(c.env);
    const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
    const all = await s.suffixes.listAll();
    return c.html(
      (await import("../pages")).renderLandingPage({
        brand,
        locale: c.get("locale"),
        user: c.get("user"),
        dict: (await import("../ui")).dict(c.get("locale")),
        setupMode: false,
        suffixes: all.map((x) => ({ etld: x.etld, priceTiers: x.priceTiers, enabled: x.enabled })),
        stats: { domains: await s.domains.countActive(), suffixes: all.length, registrations: [] },
      }),
    );
  });

  app.get("/dashboard", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const user = c.get("user")!;
    const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
    const { dict } = await import("../ui");
    const list = await s.domains.listForUser(user.id, { limit: 50 });
    const holders = await s.holders.listForUser(user.id);
    return c.html(
      (await import("../pages")).renderDashboardPage({
        brand,
        locale: c.get("locale"),
        user,
        dict: dict(c.get("locale")),
        balance: await s.points.balance(user.id),
        domains: list.items.map((d) => ({ fqdn: d.fqdn, status: d.status, expiresAt: d.expiresAt, handle: d.handle })),
        holders: holders.map((h) => ({ label: h.label, email: h.email })),
      }),
    );
  });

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
      suffixes: all.map((x) => ({ etld: x.etld, enabled: x.enabled, priceTiers: x.priceTiers, premiumPriceTiers: x.premiumPriceTiers, minYears: x.minYears, maxYears: x.maxYears, idnRegistrationEnabled: x.idnRegistrationEnabled, dnssecEnabled: x.dnssecEnabled })),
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
    const ip = c.req.header("cf-connecting-ip") ?? null;
    const res = await s.abuse.submit(input, ip);
    return ok(c, res, 201);
  });

  app.post("/api/public/abuse/status", rateLimit("abuse-status", 30, 3600), async (c) => {
    const s = await buildServices(c.env);
    const input = abuseStatusSchema.parse(await c.req.json());
    const row = await s.abuse.status(input);
    return ok(c, row); // identical shape whether found or not (anti-enumeration)
  });

}
