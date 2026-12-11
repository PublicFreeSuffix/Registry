/** routes/dashboard — user self-service JSON surface (docs/PLAN.md §2.2). */

import type { App } from "../core/kernel";
import { requireUser } from "../core/kernel";
import { ok } from "../core/response";
import { AppError } from "../core/exceptions";
import { buildServices } from "../hono-app";
import { domainRegisterSchema, domainRenewSchema, domainReleaseSchema, domainListSchema } from "../modules/domains/service";
import { holderCreateSchema, holderFieldsSchema } from "../modules/holders/service";
import { recordInputSchema } from "../modules/dns/service";
import { transferCreateSchema, transferConfirmSchema } from "../modules/transfers/service";

async function json(c: { req: { json(): Promise<unknown> } }): Promise<unknown> {
  return c.req.json();
}

export function mountDashboardRoutes(app: App): void {

  /* ------------------------------ holders ------------------------------ */

  app.get("/api/me/holders", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { holders: await s.holders.listForUser(c.get("user")!.id) });
  });

  app.post("/api/me/holders", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = holderCreateSchema.parse(await json(c));
    const holder = await s.holders.create(c.get("user")!.id, input);
    return ok(c, holder, 201);
  });

  app.patch("/api/me/holders/:id", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = holderFieldsSchema.partial().parse(await json(c));
    return ok(c, await s.holders.update(c.get("user")!.id, c.req.param("id"), input));
  });

  app.delete("/api/me/holders/:id", requireUser, async (c) => {
    const s = await buildServices(c.env);
    await s.holders.delete(c.get("user")!.id, c.req.param("id"));
    return ok(c, { ok: true });
  });

  app.post("/api/me/holders/:id/default", requireUser, async (c) => {
    const s = await buildServices(c.env);
    await s.holders.setDefault(c.get("user")!.id, c.req.param("id"));
    return ok(c, { ok: true });
  });

  /* ------------------------------ domains ------------------------------ */

  app.get("/api/me/domains", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = domainListSchema.parse({
      status: c.req.query("status") ?? "all",
      query: c.req.query("query") ?? undefined,
      cursor: c.req.query("cursor") ?? undefined,
      limit: c.req.query("limit") ? Number(c.req.query("limit")) : 20,
    });
    return ok(c, await s.domains.listForUser(c.get("user")!.id, input));
  });

  app.get("/api/me/domains/:fqdn", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.domains.byFqdnForUser(c.get("user")!.id, c.req.param("fqdn")));
  });

  app.post("/api/me/domains", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = domainRegisterSchema.parse(await json(c));
    return ok(c, await s.domains.register(c.get("user")!.id, input), 201);
  });

  app.post("/api/me/domains/renew", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = domainRenewSchema.parse(await json(c));
    return ok(c, await s.domains.renew(c.get("user")!.id, input));
  });

  app.post("/api/me/domains/release", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = domainReleaseSchema.parse(await json(c));
    return ok(c, await s.domains.release(c.get("user")!.id, input.fqdn));
  });

  /* -------------------------------- DNS -------------------------------- */

  app.get("/api/me/domains/:fqdn/records", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { records: await s.dns.listRecords(c.get("user")!.id, c.req.param("fqdn")) });
  });

  app.post("/api/me/domains/:fqdn/records", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = recordInputSchema.parse(await json(c));
    return ok(c, await s.dns.addRecord(c.get("user")!.id, c.req.param("fqdn"), input), 201);
  });

  app.patch("/api/me/domains/:fqdn/records/:id", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = recordInputSchema.partial().parse(await json(c));
    await s.dns.updateRecord(c.get("user")!.id, c.req.param("fqdn"), c.req.param("id"), input);
    return ok(c, { ok: true });
  });

  app.delete("/api/me/domains/:fqdn/records/:id", requireUser, async (c) => {
    const s = await buildServices(c.env);
    await s.dns.deleteRecord(c.get("user")!.id, c.req.param("fqdn"), c.req.param("id"));
    return ok(c, { ok: true });
  });

  /** Batch: BIND-lite import (merge/replace) or explicit record list → one-shot apply. */
  app.post("/api/me/domains/:fqdn/records/apply", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { mode?: "merge" | "replace"; records?: unknown; bindLite?: string };
    const mode = body.mode === "replace" ? "replace" : "merge";
    const { parseBindLite } = await import("../modules/dns/service");
    if (body.bindLite !== undefined) {
      const parsed = parseBindLite(String(body.bindLite), c.req.param("fqdn").toLowerCase());
      if (parsed.errors.length > 0) return ok(c, { applied: 0, errors: parsed.errors }, 400);
      return ok(c, await s.dns.applyRecords(c.get("user")!.id, c.req.param("fqdn"), mode, parsed.records));
    }
    const records = (Array.isArray(body.records) ? body.records : []).map((r) => recordInputSchema.parse(r as never));
    return ok(c, await s.dns.applyRecords(c.get("user")!.id, c.req.param("fqdn"), mode, records));
  });

  app.get("/api/me/domains/:fqdn/ns", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.dns.apexNs(c.get("user")!.id, c.req.param("fqdn")));
  });

  app.post("/api/me/domains/:fqdn/dnssec", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { enabled?: boolean };
    return ok(c, await s.dns.setDnssec(c.get("user")!.id, c.req.param("fqdn"), body.enabled === true));
  });

  app.get("/api/me/domains/:fqdn/zone-status", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.dns.pollZoneStatus(c.get("user")!.id, c.req.param("fqdn")));
  });

  /** BIND zone-file export (text/plain). */
  app.get("/api/me/domains/:fqdn/records/export", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const text = await s.dns.exportZoneFile(c.get("user")!.id, c.req.param("fqdn"));
    return new Response(text, { status: 200, headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${c.req.param("fqdn")}.zone"` } });
  });

  /** Bulk enable/disable/delete of selected records (docs/PLAN.md §3-1). */
  app.post("/api/me/domains/:fqdn/records/bulk", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const body = (await json(c)) as { action?: "enable" | "disable" | "delete"; ids?: string[] };
    if (!body.action || !Array.isArray(body.ids)) throw new AppError("bad_request", "action and ids are required");
    return ok(c, await s.dns.bulkRecords(c.get("user")!.id, c.req.param("fqdn"), body.action, body.ids));
  });

  /* ----------------------------- transfers ----------------------------- */

  app.post("/api/me/transfers", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = transferCreateSchema.parse(await json(c));
    return ok(c, await s.transfers.createCode(c.get("user")!.id, input.fqdn), 201);
  });

  app.post("/api/me/transfers/confirm", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = transferConfirmSchema.parse(await json(c));
    return ok(c, await s.transfers.confirm(c.get("user")!.id, input));
  });

  app.post("/api/me/transfers/cancel", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const input = transferCreateSchema.parse(await json(c));
    return ok(c, await s.transfers.cancel(c.get("user")!.id, input.fqdn));
  });

  /* ------------------------- points & invites -------------------------- */

  app.get("/api/me/points/history", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.points.history(c.get("user")!.id, { cursor: c.req.query("cursor") ?? undefined }));
  });

  app.get("/api/me/invites", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, await s.invites.stats(c.get("user")!.id));
  });
}
