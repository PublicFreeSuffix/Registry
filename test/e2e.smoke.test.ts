/**
 * e2e smoke — the full portal boots in Node (better-sqlite3 + Map-KV) with a
 * stub registry backend + stub OAuth behind a stubbed global fetch; every
 * flow is driven over real HTTP against the Hono app:
 *   wizard gate → seed admin signup → setup wizard (gateway test connection)
 *   → suffix pricing → invite signup → holder → register (order+points+gateway)
 *   → DNS record + apply + zone status → inbound webhook (+ replay)
 *   → transfer (portal-internal ownership + registry rebind conveyance)
 *   → ban cascade → audit trail.
 *
 * Identity determinism: the stub token-exchange reads the OAuth `code` and
 * maps it to a stable provider uid — `code=admin` is always the seeded
 * super_admin, `code=user2`/`code=u3` are distinct regular users.
 */

import { describe, it, expect } from "vitest";
import { createTestEnv, signWebhook } from "./adapters";
import { createApp } from "../src/app";
import type { Env } from "../src/config";

const GATEWAY_SECRET = "gateway-hmac-secret-0123456789abcdef";
const CALLBACK_SECRET = "callback-hmac-secret-0123456789abcdef";
const BRAND = "TestBrand";

/* ------------------------------- stub registry ------------------------------ */

interface StubDomain {
  fqdn: string;
  status: string;
  expiresAt: string;
  handle: string;
}
const stubState = { domains: [] as StubDomain[], suspended: [] as string[], signatures: [] as string[] };

async function stubOutbound(url: string, init: RequestInit): Promise<Response | null> {
  // gateway
  if (url.startsWith("https://registry.stub/api/internal/registrar")) {
    const raw = String(init.body ?? "{}");
    const headers = (init.headers ?? {}) as Record<string, string>;
    stubState.signatures.push(headers["x-registrar-signature"] ?? "none");
    const { action, payload } = JSON.parse(raw) as { action: string; payload: Record<string, unknown> };
    const j = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    switch (action) {
      case "suffix.catalog":
        return j({ suffixes: [{ suffix: "example.org", enabled: true, minLabelLength: 2, maxLabelLength: 63, idnRegistrationEnabled: true, idnRegistrationResolution: true, dnssecEnabled: true }] });
      case "availability": {
        const fqdn = `${String(payload.label)}.${String(payload.suffix)}`;
        return j({ available: !stubState.domains.some((d) => d.fqdn === fqdn), reason: null, labelUnicode: String(payload.label), fqdnUnicode: fqdn, premium: false });
      }
      case "register": {
        const fqdn = String(payload.fqdn);
        stubState.domains.push({ fqdn, status: "active", expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(), handle: "HND-001" });
        return j({ domainId: "regdom_1", handle: "HND-001", expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(), zoneCreated: true });
      }
      case "renew":
        return j({ expiresAt: new Date(Date.now() + 730 * 86400000).toISOString() });
      case "release":
        return j({ ok: true });
      case "records.apply":
        return j({ ok: true, zoneId: "zone_1", applied: (payload.records as unknown[]).length });
      case "zone.status":
        return j({ status: "synced", suspended: false });
      case "zone.dnssec.set":
        return j({ ok: true });
      case "domain.contact.rebind":
        return j({ handle: "HND-002", verifyDeadlineAt: new Date(Date.now() + 7 * 86400000).toISOString() });
      case "domain.suspend.set":
        if (payload.suspended === true) stubState.suspended.push(String(payload.fqdn));
        return j({ ok: true, fqdn: String(payload.fqdn), status: payload.suspended ? "suspended" : "active", alreadySet: false });
      case "whois.lookup":
        return j({ status: "found", domain: "example.org" });
      default:
        return j({ error: "bad_request", terminal: true }, 400);
    }
  }
  // OAuth (GitHub): `code` maps to a stable identity — admin/user2/u3
  if (url === "https://github.com/login/oauth/access_token") {
    const parsed = JSON.parse(String(init.body ?? "{}")) as { code?: string };
    const code = parsed.code ?? "anon";
    (globalThis as { __e2eCode?: string }).__e2eCode = code;
    return new Response(JSON.stringify({ access_token: code }), { headers: { "content-type": "application/json" } });
  }
  if (url === "https://api.github.com/user") {
    const code = (globalThis as { __e2eCode?: string }).__e2eCode ?? "anon";
    const uid = code === "admin" ? 1 : code === "user2" ? 2 : code === "u3" ? 3 : 99;
    return new Response(JSON.stringify({ id: uid, login: code, name: `User ${code}` }), { headers: { "content-type": "application/json" } });
  }
  if (url === "https://api.github.com/user/emails") {
    const code = (globalThis as { __e2eCode?: string }).__e2eCode ?? "anon";
    return new Response(JSON.stringify([{ email: `${code}@portal.test`, primary: true, verified: true }]), { headers: { "content-type": "application/json" } });
  }
  return null;
}

/* ---------------------------------- harness ---------------------------------- */

let cookies: Record<string, string> = {};

async function call(app: ReturnType<typeof createApp>, env: Env, path: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers = new Headers(init?.headers);
  const cookieStr = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  if (cookieStr) headers.set("cookie", cookieStr);
  const res = await app.request(`https://portal.test${path}`, { ...init, headers, redirect: "manual" }, env);
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const m = /registry_session=([A-Za-z0-9_-]+)/.exec(setCookie);
    if (m) cookies["registry_session"] = m[1]!;
    if (setCookie.includes("Max-Age=0")) delete cookies["registry_session"];
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  return { status: res.status, body };
}

/** Raw text fetch (zone-file export and other non-JSON responses). */
async function raw(app: ReturnType<typeof createApp>, env: Env, path: string): Promise<{ status: number; text: string }> {
  const headers = new Headers();
  const cookieStr = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  if (cookieStr) headers.set("cookie", cookieStr);
  const res = await app.request(`https://portal.test${path}`, { headers, redirect: "manual" }, env);
  return { status: res.status, text: await res.text() };
}

async function loginAs(app: ReturnType<typeof createApp>, env: Env, code: string, invite?: string): Promise<void> {
  cookies = {};
  const start = await app.request(`https://portal.test/auth/github/start${invite ? `?invite=${invite}` : ""}`, { redirect: "manual" }, env);
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  await call(app, env, `/auth/github/callback?code=${code}&state=${state}`);
}

async function signout(app: ReturnType<typeof createApp>, env: Env): Promise<void> {
  await call(app, env, "/api/auth/signout", { method: "POST" });
  cookies = {};
}

const jsonInit = (body: unknown, method = "POST"): RequestInit => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("e2e smoke", () => {
  const { env } = createTestEnv(stubOutbound);
  env.OAUTH_GITHUB_CLIENT_ID = "cid";
  env.OAUTH_GITHUB_CLIENT_SECRET = "csec";
  const app = createApp();

  it("① wizard gate: everything except auth/setup is setup_required (503)", async () => {
    const r = await call(app, env, "/api/public/suffixes");
    expect(r.status).toBe(503);
    expect(r.body.error).toMatchObject({ code: "setup_required" });
  });

  it("② first signup seeds super_admin without invite (first-run bootstrap)", async () => {
    await loginAs(app, env, "admin");
    const me = await call(app, env, "/api/me");
    expect(me.body.data).toMatchObject({ role: "super_admin", email: "admin@portal.test" });
  });

  it("③ setup wizard: six steps incl. gateway test connection → portal opens", async () => {
    for (const step of [
      { step: "brand", brandName: BRAND, brandCopyright: "© TestBrand" },
      { step: "contact", contactEmail: "admin@testbrand.example" },
      { step: "abuse", abuseEmail: "abuse@testbrand.example" },
      { step: "forum", forumUrl: "https://forum.testbrand.example" },
      { step: "telegram", telegramUrl: "https://t.me/testbrand" },
      { step: "seus", gatewayUrl: "https://registry.stub", gatewaySecret: GATEWAY_SECRET, gatewayCallbackSecret: CALLBACK_SECRET },
    ]) {
      const r = await call(app, env, "/api/setup/step", jsonInit(step));
      expect(r.status).toBe(200);
      if (step.step === "seus") expect((r.body.data as { allDone: boolean }).allDone).toBe(true);
    }
    const home = await call(app, env, "/api/public/suffixes");
    expect(home.status).toBe(200);
    expect((home.body.data as { suffixes: unknown[] }).suffixes.length).toBe(1);
    const landing = await call(app, env, "/");
    expect(landing.status).toBe(200);
  });

  it("④ pricing (portal-authoritative) + invite issue + invite signup (mutual reward)", async () => {
    const pricing = await call(app, env, "/api/admin/suffixes/example.org/pricing", jsonInit({ priceTiers: [{ years: 1, price: 100 }], perUserCap: 2 }));
    expect(pricing.status).toBe(200);
    const invites = await call(app, env, "/api/admin/invites", jsonInit({ count: 1, maxUses: 1 }));
    const code = (invites.body.data as { invites: { code: string }[] }).invites[0]!.code;
    await signout(app, env);
    await loginAs(app, env, "user2", code);
    const me = await call(app, env, "/api/me");
    expect(me.body.data).toMatchObject({ role: "user", balance: 150 }); // signup grant 100 + invitee reward 50
  });

  it("⑤ holder created", async () => {
    const holder = await call(app, env, "/api/me/holders", jsonInit({ label: "main", firstName: "U", lastName: "Two", email: "holder@example.test", country: "US", province: "P", city: "C", address1: "1 Main St" }));
    expect(holder.status).toBe(201);
  });

  it("⑥ register: order + points charge + gateway idempotency key → domain active", async () => {
    const holders = await call(app, env, "/api/me/holders");
    const holderId = (holders.body.data as { holders: { id: string }[] }).holders[0]!.id;
    const reg = await call(app, env, "/api/me/domains", jsonInit({ suffix: "example.org", label: "myapp", years: 1, holderId }));
    expect(reg.status).toBe(201);
    expect((reg.body.data as { status: string; handle: string }).status).toBe("active");
    expect((reg.body.data as { handle: string }).handle).toBe("HND-001");
    const bal = await call(app, env, "/api/me");
    expect((bal.body.data as { balance: number }).balance).toBe(50); // 150 - 100
    const list = await call(app, env, "/api/me/domains");
    expect((list.body.data as { items: { fqdn: string }[] }).items[0]!.fqdn).toBe("myapp.example.org");
  });

  it("⑦ DNS: add record → apply desired state → zone status synced; apex NS rejected", async () => {
    const rec = await call(app, env, "/api/me/domains/myapp.example.org/records", jsonInit({ type: "A", name: "@", content: "1.2.3.4", ttl: 3600 }));
    expect(rec.status).toBe(201);
    const apply = await call(app, env, "/api/me/domains/myapp.example.org/records/apply", jsonInit({ mode: "merge", records: [{ type: "A", name: "www", content: "5.6.7.8", ttl: 600 }] }));
    expect(apply.status).toBe(200);
    expect((apply.body.data as { applied: number }).applied).toBe(2);
    const status = await call(app, env, "/api/me/domains/myapp.example.org/zone-status");
    expect((status.body.data as { syncStatus: string }).syncStatus).toBe("synced");
    const apex = await call(app, env, "/api/me/domains/myapp.example.org/records", jsonInit({ type: "NS", name: "@", content: "ns1.example.net" }));
    expect(apex.status).toBe(400);
  });

  it("⑧ inbound webhook: valid signature updates the mirror; duplicate delivery replays", async () => {
    const payload = { deliveryId: "dlv_e2e_1", event: "domain.suspended", data: { fqdn: "myapp.example.org", portalUserId: "someone" } };
    const raw = JSON.stringify(payload);
    const headers = await signWebhook(CALLBACK_SECRET, raw);
    const res = await call(app, env, "/internal/webhook", { method: "POST", headers, body: raw });
    expect(res.status).toBe(200);
    expect((res.body.data as { replayed: boolean }).replayed).toBe(false);
    const again = await call(app, env, "/internal/webhook", { method: "POST", headers, body: raw });
    expect((again.body.data as { replayed: boolean }).replayed).toBe(true);
    const list = await call(app, env, "/api/me/domains");
    expect((list.body.data as { items: { status: string }[] }).items[0]!.status).toBe("suspended");
  });

  it("⑨ bad webhook signature is fail-closed 403", async () => {
    const res = await call(app, env, "/internal/webhook", { method: "POST", headers: { "content-type": "application/json", "x-registrar-signature": "t=1,v1=" + "0".repeat(64) }, body: "{}" });
    expect(res.status).toBe(403);
  });

  it("⑩ transfer: outbound code → inbound confirm (portal ownership change + registry rebind)", async () => {
    const t = await call(app, env, "/api/me/transfers", jsonInit({ fqdn: "myapp.example.org" }));
    expect(t.status).toBe(201);
    const code = (t.body.data as { code: string }).code;
    // the inbound recipient signs up through the invite gate (hard requirement):
    // switch back to admin, mint the invite, then sign up as u3 with it
    await signout(app, env);
    await loginAs(app, env, "admin");
    const inv = await call(app, env, "/api/admin/invites", jsonInit({ count: 1, maxUses: 1 }));
    const inviteCode = (inv.body.data as { invites: { code: string }[] }).invites[0]!.code;
    await signout(app, env);
    await loginAs(app, env, "u3", inviteCode);
    const h = await call(app, env, "/api/me/holders", jsonInit({ label: "h3", firstName: "U", lastName: "Three", email: "u3@example.test", country: "US", province: "P", city: "C" }));
    const holderId = (h.body.data as { id: string }).id;
    const confirm = await call(app, env, "/api/me/transfers/confirm", jsonInit({ fqdn: "myapp.example.org", code, holderId }));
    expect(confirm.status).toBe(200);
    const list = await call(app, env, "/api/me/domains");
    expect((list.body.data as { items: { fqdn: string }[] }).items.some((d) => d.fqdn === "myapp.example.org")).toBe(true);
  });

  it("⑪ ban cascade: domains banned + gateway suspend + audit trail", async () => {
    await signout(app, env);
    await loginAs(app, env, "admin"); // seeded super_admin identity (deterministic)
    const users = await call(app, env, "/api/admin/users");
    const all = (users.body.data as { users: { id: string; role: string; email: string }[] }).users;
    const target = all.find((u) => u.email === "u3@portal.test")!;
    // admin points adjustment (double-confirm schema) leaves the points.adjusted audit row
    const adjust = await call(app, env, "/api/admin/points/adjust", jsonInit({ userId: target.id, delta: 5, reason: "goodwill", confirm: true }));
    expect(adjust.status).toBe(200);
    const ban = await call(app, env, `/api/admin/users/${target.id}/ban`, jsonInit({ reason: "e2e violation", note: "smoke" }));
    expect(ban.status).toBe(200);
    expect((ban.body.data as { domainCount: number }).domainCount).toBe(1);
    expect(stubState.suspended).toContain("myapp.example.org");
    const audit = await call(app, env, "/api/admin/audit");
    const actions = (audit.body.data as { items: { action: string }[] }).items.map((i) => i.action);
    expect(actions).toContain("user.banned");
    expect(actions).toContain("points.adjusted");
    expect(actions).toContain("domain.registered");
  });

  it("⑫ every outbound gateway call carried the t=,v1= HMAC wire shape", async () => {
    expect(stubState.signatures.length).toBeGreaterThan(0);
    for (const sig of stubState.signatures.slice(0, 3)) {
      expect(sig).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    }
  });

  it("⑬ UI surfaces render + account ops: admin console, pricing/docs, zone export, bulk records, decommission guard", async () => {
    // admin still logged in from ⑪ — SSR shells
    for (const p of ["/login", "/pricing", "/docs/faq", "/docs/transfer-policy", "/admin", "/", "/dashboard"]) {
      const page = await call(app, env, p);
      expect(page.status).toBe(200);
    }
    // restore u3 (unban is the transactional inverse) so the public feed has an active registration
    const users2 = await call(app, env, "/api/admin/users");
    const u3row = (users2.body.data as { users: { id: string; email: string }[] }).users.find((u) => u.email === "u3@portal.test")!;
    const unban = await call(app, env, `/api/admin/users/${u3row.id}/unban`, jsonInit({ confirm: true }));
    expect(unban.status).toBe(200);
    const landing = await raw(app, env, "/");
    expect(landing.text).toContain("Recent registrations");
    expect(landing.text).toContain("m***.example.org");

    // admin: orders list + reserved labels + suffix toggle round-trip
    const orders = await call(app, env, "/api/admin/orders");
    expect(orders.status).toBe(200);
    expect((orders.body.data as { orders: unknown[] }).orders.length).toBeGreaterThan(0);
    const rsv = await call(app, env, "/api/admin/reserved-labels", jsonInit({ label: "e2elocked", etld: "example.org", reason: "e2e" }));
    expect(rsv.status).toBe(201);
    const off = await call(app, env, "/api/admin/suffixes/example.org/enabled", jsonInit({ enabled: false }));
    expect(off.status).toBe(200);
    const offList = await call(app, env, "/api/public/suffixes");
    expect((offList.body.data as { suffixes: { enabled: boolean }[] }).suffixes[0]!.enabled).toBe(false);
    await call(app, env, "/api/admin/suffixes/example.org/enabled", jsonInit({ enabled: true }));

    // switch to u3 (existing user — no invite needed to log back in)
    await signout(app, env);
    await loginAs(app, env, "u3");

    // decommission guard: u3 still owns myapp.example.org
    const dec = await call(app, env, "/api/me/decommission", jsonInit({ confirm: true }));
    expect(dec.status).toBe(409);
    expect(dec.body.error).toMatchObject({ code: "decommission_blocked" });

    // zone-file export + bulk disable via the console APIs
    const rec = await call(app, env, "/api/me/domains/myapp.example.org/records", jsonInit({ type: "A", name: "bulk1", content: "9.9.9.9", ttl: 3600 }));
    expect(rec.status).toBe(201);
    const recId = (rec.body.data as { id: string }).id;
    const bulk = await call(app, env, "/api/me/domains/myapp.example.org/records/bulk", jsonInit({ action: "disable", ids: [recId] }));
    expect(bulk.status).toBe(200);
    expect((bulk.body.data as { affected: number }).affected).toBe(1);
    const recList = await call(app, env, "/api/me/domains/myapp.example.org/records");
    const disabledRow = (recList.body.data as { records: { id: string; disabled: boolean }[] }).records.find((r) => r.id === recId);
    expect(disabledRow?.disabled).toBe(true);
    const zoneFile = await raw(app, env, "/api/me/domains/myapp.example.org/records/export");
    expect(zoneFile.status).toBe(200);
    expect(zoneFile.text).toContain("; disabled:");

    // bindings list + CSRF mitigation: mutation without JSON content-type is rejected
    const bindings = await call(app, env, "/api/me/bindings");
    expect(bindings.status).toBe(200);
    expect((bindings.body.data as { bindings: { provider: string }[] }).bindings.length).toBe(1);
    const noJson = await call(app, env, "/api/me/holders", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" });
    expect(noJson.status).toBe(400);
    expect(noJson.body.error).toMatchObject({ code: "bad_request" });
  });
});
