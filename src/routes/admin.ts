/** routes/admin — admin JSON surface (docs/PLAN.md §2.3): users/domains/zones/invites/abuse/audit. */

import type { App } from "../core/kernel";
import { requireAdmin, requireSuperAdmin } from "../core/kernel";
import { ok } from "../core/response";
import { AppError } from "../core/exceptions";
import { buildServices } from "../app";
import { renderAdminPage } from "../views/admin";
import { banReasonSchema, pointsAdjustSchema } from "../modules/admin/service";

async function json(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  return c.req.json();
}

export function mountAdminRoutes(app: App): void {
  /** Admin console (SSR shell; data through the JSON APIs below). */
  app.get("/admin", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const user = c.get("user")!;
    const brand = (await s.settings.get("brand.name" as never)) ?? "Registry";
    const suffixes = await s.suffixes.listAll();
    return c.html(
      renderAdminPage({
        brand,
        locale: c.get("locale"),
        user: { email: user.email, role: user.role },
        suffixes: suffixes.map((x) => ({ etld: x.etld, enabled: x.enabled })),
      }),
    );
  });

  /* -------------------------------- users -------------------------------- */

  app.get("/api/admin/users", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, {
      users: await s.admin.listUsers({ status: c.req.query("status") ?? undefined, query: c.req.query("query") ?? undefined }),
    });
  });

  app.get("/api/admin/users/:id", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const user = await s.users.findById(c.req.param("id"));
    if (!user) return ok(c, null, 404);
    return ok(c, {
      user,
      domains: (await s.admin.listDomains({ limit: 100 })).filter((d) => d.userId === user.id),
      points: await s.points.balance(user.id),
      invites: await s.invites.stats(user.id),
    });
  });

  app.post("/api/admin/users/:id/ban", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const input = banReasonSchema.parse(await json(c));
    return ok(c, await s.admin.banUser(c.get("user")!.id, c.req.param("id"), input));
  });

  app.post("/api/admin/users/:id/unban", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { confirm?: boolean };
    await s.admin.unbanUser(c.get("user")!.id, c.req.param("id"), body.confirm === true);
    return ok(c, { ok: true });
  });

  app.post("/api/admin/points/adjust", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const input = pointsAdjustSchema.parse(await json(c));
    return ok(c, await s.admin.adjustPoints(c.get("user")!.id, input));
  });

  /* ------------------------------- domains ------------------------------- */

  app.get("/api/admin/domains", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { domains: await s.admin.listDomains({ status: c.req.query("status") ?? undefined, query: c.req.query("query") ?? undefined }) });
  });

  app.post("/api/admin/domains/suspend", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { fqdn?: string; suspended?: boolean; reason?: string };
    if (!body.fqdn || typeof body.suspended !== "boolean") return ok(c, { error: "fqdn and suspended required" }, 400);
    return ok(c, await s.admin.setDomainSuspended(c.get("user")!.id, body.fqdn, body.suspended, body.reason ?? "admin action"));
  });

  /* -------------------------------- zones -------------------------------- */

  app.get("/api/admin/zones", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { zones: await s.admin.listZones({}) });
  });

  app.post("/api/admin/zones/:fqdn/reconverge", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.admin.forceZoneReconverge(c.get("user")!.id, c.req.param("fqdn")));
  });

  /* ------------------------------- invites ------------------------------- */

  app.get("/api/admin/invites", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { invites: await s.admin.invites.list() });
  });

  app.post("/api/admin/invites", requireSuperAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { count?: number; maxUses?: number; expiresAt?: number | null };
    const rows = await s.admin.invites.generate(c.get("user")!.id, { count: body.count ?? 1, maxUses: body.maxUses ?? 1, expiresAt: body.expiresAt ?? null });
    return ok(c, { invites: rows }, 201);
  });

  app.post("/api/admin/invites/:id/disabled", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { disabled?: boolean };
    await s.admin.invites.setDisabled(c.get("user")!.id, c.req.param("id"), body.disabled === true);
    return ok(c, { ok: true });
  });

  /* -------------------------------- abuse -------------------------------- */

  app.get("/api/admin/abuse", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { reports: await s.abuse.list(c.req.query("status") ?? undefined) });
  });

  app.post("/api/admin/abuse/:id/note", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { note?: string };
    await s.abuse.addNote(c.get("user")!.id, c.req.param("id"), body.note ?? "");
    return ok(c, { ok: true });
  });

  /* ------------------------------- suffixes ------------------------------- */

  app.post("/api/admin/suffixes/:etld/pricing", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { priceTiers?: { years: number; price: number }[]; premiumPriceTiers?: { maxLen: number; price: number }[]; perUserCap?: number | null };
    if (body.priceTiers) await s.suffixes.upsertPriceTiers(c.req.param("etld").toLowerCase(), body.priceTiers);
    if (body.premiumPriceTiers) await s.suffixes.upsertPremiumTiers(c.req.param("etld").toLowerCase(), body.premiumPriceTiers);
    if (body.perUserCap !== undefined) await s.suffixes.setPerUserCap(c.req.param("etld").toLowerCase(), body.perUserCap);
    await s.audit.record({ actorId: c.get("user")!.id, action: "suffix.pricing.updated", targetType: "suffix", targetId: c.req.param("etld") });
    return ok(c, { ok: true });
  });

  /* -------------------------------- audit -------------------------------- */

  app.get("/api/admin/audit", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.audit.list({ targetType: c.req.query("targetType") ?? undefined, targetId: c.req.query("targetId") ?? undefined, cursor: c.req.query("cursor") ?? undefined }));
  });

  /* ------------------------- orders / holders / suffix ops ------------------------- */

  app.get("/api/admin/orders", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { orders: await s.admin.listOrders({ status: c.req.query("status") ?? undefined, kind: c.req.query("kind") ?? undefined }) });
  });

  app.get("/api/admin/holders", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { holders: await s.admin.listHolders({ userId: c.req.query("userId") ?? undefined }) });
  });

  app.post("/api/admin/reserved-labels", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { label?: string; etld?: string | null; reason?: string };
    if (!body.label || !body.reason) throw new AppError("bad_request", "label and reason are required");
    await s.admin.addReservedLabel(c.get("user")!.id, { label: body.label, etld: body.etld ?? null, reason: body.reason });
    return ok(c, { ok: true }, 201);
  });

  app.post("/api/admin/reserved-labels/remove", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { label?: string; etld?: string | null };
    if (!body.label) throw new AppError("bad_request", "label required");
    await s.admin.removeReservedLabel(c.get("user")!.id, body.label, body.etld ?? null);
    return ok(c, { ok: true });
  });

  app.post("/api/admin/suffixes/:etld/enabled", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { enabled?: boolean };
    await s.admin.setSuffixEnabled(c.get("user")!.id, c.req.param("etld"), body.enabled === true);
    return ok(c, { ok: true });
  });

  /** Admin manual renew/release on behalf of a user (audited; no points movement). */
  app.post("/api/admin/domains/renew", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { fqdn?: string; months?: number };
    if (!body.fqdn) throw new AppError("bad_request", "fqdn required");
    return ok(c, await s.admin.adminRenew(c.get("user")!.id, body.fqdn, Number(body.months ?? 12)));
  });

  app.post("/api/admin/domains/release", requireAdmin, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { fqdn?: string };
    if (!body.fqdn) throw new AppError("bad_request", "fqdn required");
    await s.admin.adminRelease(c.get("user")!.id, body.fqdn);
    return ok(c, { ok: true });
  });
}
