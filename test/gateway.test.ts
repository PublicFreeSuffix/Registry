/** unit: gateway client signing / webhook verification (fail-closed) / idempotent replay. */

import { describe, it, expect } from "vitest";
import { HttpGatewayClient, verifyWebhookSignature } from "../src/modules/gateway/client";
import { createWebhookService } from "../src/modules/gateway/webhook";
import { EventBus } from "../src/core/events/bus";
import { createTestEnv, signWebhook } from "./adapters";
import { verifyHmac } from "../src/helpers/hmac";

const SECRET = "gateway-hmac-secret-0123456789abcdef";

function stubGateway(handler: (action: string, payload: Record<string, unknown>, sig: string | null, delivery: string | null) => { status: number; body: Record<string, unknown> }): (url: string, init: RequestInit) => Promise<Response | null> {
  return async (url: string, init: RequestInit): Promise<Response | null> => {
    if (!url.endsWith("/api/internal/registrar")) return null;
    const body = String(init.body ?? "");
    const headers = (init.headers ?? {}) as Record<string, string>;
    const parsed = JSON.parse(body) as { action: string; payload: Record<string, unknown> };
    const out = handler(parsed.action, parsed.payload, headers["x-registrar-signature"] ?? null, headers["x-registrar-delivery"] ?? null);
    return new Response(JSON.stringify(out.body), { status: out.status });
  };
}

describe("gateway client", () => {
  it("signs t=<ts>,v1=<hex> over `${ts}.${body}`", async () => {
    const seen: { sig: string | null; body: string } = { sig: null, body: "" };
    const { env } = createTestEnv(
      stubGateway((_a, _p, sig, _delivery) => {
        seen.sig = sig;
        return { status: 200, body: { ok: true, suffixes: [] } };
      }),
    );
    // capture the exact body from init (stubGateway hides it) — wrap fetch
    const orig = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (seen) seen.body = String(init?.body ?? "");
      return orig(input as never, init);
    }) as typeof fetch;
    void env;
    const client = new HttpGatewayClient({ url: "https://registry.stub", secret: SECRET });
    const res = await client.suffixCatalog();
    globalThis.fetch = orig;
    expect(res.suffixes).toEqual([]);
    expect(seen.sig).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(seen.sig!)!;
    expect(await verifyHmac(SECRET, Number(m[1]!), seen.body, m[2]!)).toBe(true);
  });

  it("delivery idempotency key flows through on register", async () => {
    let delivery: string | null = null;
    const { env } = createTestEnv(
      stubGateway((_a, _p, _sig, d) => {
        delivery = d;
        return { status: 200, body: { domainId: "dom_1", handle: "HND1", expiresAt: new Date(Date.now() + 86400000).toISOString(), zoneCreated: true } };
      }),
    );
    void env;
    const client = new HttpGatewayClient({ url: "https://registry.stub", secret: SECRET });
    await client.register({ fqdn: "a.example.org", years: 1, contact: { firstName: "A", lastName: "B", email: "a@b.co", country: "US", province: "X", city: "Y" }, idempotencyKey: "order:1" });
    expect(delivery).toBe("order:1");
  });

  it("maps error envelopes preserving terminal semantics", async () => {
    const { env } = createTestEnv(
      stubGateway(() => ({ status: 409, body: { error: "domain_taken", terminal: true } })),
    );
    void env;
    const client = new HttpGatewayClient({ url: "https://registry.stub", secret: SECRET });
    await expect(client.availability("a", "example.org")).rejects.toMatchObject({ code: "domain_taken", terminal: true });
  });
});

describe("webhook verification (fail-closed)", () => {
  const data = { deliveryId: "dlv_1", event: "domain.registered", data: { fqdn: "a.example.org", portalUserId: "u1", expiresAt: new Date().toISOString() } };
  const raw = JSON.stringify(data);

  it("accepts a valid signature and rejects bad/expired/mismatched ones", async () => {
    const headers = await signWebhook(SECRET, raw);
    const okSig = await verifyWebhookSignature(raw, headers["x-registrar-signature"], SECRET);
    expect(okSig.deliveryId).toBe("dlv_1");
    await expect(verifyWebhookSignature(raw, null, SECRET)).rejects.toMatchObject({ code: "forbidden" });
    await expect(verifyWebhookSignature(raw, "t=1,v1=" + "0".repeat(64), SECRET)).rejects.toMatchObject({ code: "forbidden" });
    const stale = { "x-registrar-signature": "t=" + Math.floor(Date.now() / 1000 - 4000) + ",v1=" + "a".repeat(64) };
    await expect(verifyWebhookSignature(raw, stale["x-registrar-signature"], SECRET)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("duplicate deliveryId is an idempotent replay; events fire once", async () => {
    const { db } = createTestEnv();
    const bus = new EventBus((p) => void p.catch(() => {}));
    const seen: string[] = [];
    bus.on("domain.registered", (e) => {
      seen.push((e.payload as { fqdn: string }).fqdn);
    });
    const svc = createWebhookService(db, bus);
    const first = await svc.consume({ deliveryId: "dlv_x", event: "domain.registered", data: { fqdn: "a.example.org", portalUserId: "u1" } });
    expect(first.replayed).toBe(false);
    const second = await svc.consume({ deliveryId: "dlv_x", event: "domain.registered", data: { fqdn: "a.example.org", portalUserId: "u1" } });
    expect(second.replayed).toBe(true);
    await bus.flush();
    expect(seen).toEqual(["a.example.org"]); // exactly once
  });
});
