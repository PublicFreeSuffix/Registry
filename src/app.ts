/**
 * src/app.ts — Worker assembly (docs/ARCHITECTURE.md §3): container → core
 * singletons → module services → kernel middleware → module routes. The
 * services bundle is cached per-env (WeakMap) so isolate-lifetime bindings
 * survive across requests without polluting globals.
 */

import { Hono } from "hono";
import type { Env } from "./config";
import type { App, AppVars, SessionUser } from "./core/kernel";
import { SESSION_COOKIE, rateLimit, readSessionCookie, securityHeaders } from "./core/kernel";
import { Cache, KvCache } from "./core/cache";
import { EventBus } from "./core/events/bus";
import { D1Queue } from "./core/queue";
import { getD1Db, type Db } from "./core/db";
import { toEnvelope, AppError } from "./core/exceptions";
import { ok, fail, page } from "./core/response";
import { detectLocale } from "./ui";
import { createSettingsService, SettingKeys } from "./modules/settings/service";
import { createAuditService } from "./modules/audit/service";
import { HttpGatewayClient, verifyWebhookSignature, type GatewayClient } from "./modules/gateway/client";
import { createWebhookService } from "./modules/gateway/webhook";
import { createUsersService } from "./modules/users/service";
import { createInvitesService } from "./modules/invites/service";
import { createPointsService } from "./modules/points/service";
import { registerPointsListeners } from "./modules/points/listeners";
import { createHoldersService } from "./modules/holders/service";
import { createSuffixesService } from "./modules/suffixes/service";
import { createDomainsService } from "./modules/domains/service";
import { createDnsService } from "./modules/dns/service";
import { createTransfersService } from "./modules/transfers/service";
import { createAbuseService } from "./modules/abuse/service";
import { createAuthService } from "./modules/auth/service";
import { createAdminService } from "./modules/admin/service";
import { CloudflareTurnstile, turnstileDisabled, type OAuthProvider, GitHubProvider, GoogleProvider } from "./modules/auth/oauth";
import { mountPublicRoutes } from "./routes/public";
import { mountAuthRoutes } from "./routes/auth";
import { mountDashboardRoutes } from "./routes/dashboard";
import { mountAdminRoutes } from "./routes/admin";
import { mountInternalRoutes } from "./routes/internal";
import { mountSetupRoutes } from "./routes/setup";
import { renderLandingPage } from "./pages";

export interface Services {
  env: Env;
  db: Db;
  cache: Cache;
  bus: EventBus;
  queue: D1Queue;
  settings: ReturnType<typeof createSettingsService>;
  audit: ReturnType<typeof createAuditService>;
  gateway: GatewayClient;
  webhook: ReturnType<typeof createWebhookService>;
  users: ReturnType<typeof createUsersService>;
  invites: ReturnType<typeof createInvitesService>;
  points: ReturnType<typeof createPointsService>;
  holders: ReturnType<typeof createHoldersService>;
  suffixes: ReturnType<typeof createSuffixesService>;
  domains: ReturnType<typeof createDomainsService>;
  dns: ReturnType<typeof createDnsService>;
  transfers: ReturnType<typeof createTransfersService>;
  abuse: ReturnType<typeof createAbuseService>;
  auth: ReturnType<typeof createAuthService>;
  admin: ReturnType<typeof createAdminService>;
  oauthProviders: OAuthProvider[];
  turnstileVerifier: { verify(token: string | undefined, ip: string | null): Promise<boolean> };
}

const bundles = new WeakMap<object, Services>();

/** Gateway config is read through the settings single source with a short KV cache. */
class LazyGatewayClient implements GatewayClient {
  private inner: Promise<HttpGatewayClient> | null = null;
  constructor(private services: () => Promise<{ url: string; secret: string }>, private fallback: HttpGatewayClient | null = null) {}
  private async client(): Promise<HttpGatewayClient> {
    if (!this.inner) {
      this.inner = (async () => {
        const cfg = await this.services();
        return new HttpGatewayClient(cfg);
      })();
    }
    return this.inner;
  }
  async call(action: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return (await this.client()).call(action, payload, idempotencyKey);
  }
  availability(label: string, suffix: string) { return this.call("availability", { label, suffix }) as never; }
  suffixCatalog() { return this.call("suffix.catalog", {}) as never; }
  domainList(input: { cursor?: string; limit?: number; fqdn?: string }) { return this.call("domain.list", input) as never; }
  register(input: { fqdn: string; years: number; contact: never; idempotencyKey: string }) { return this.call("register", { fqdn: input.fqdn, years: input.years, contact: input.contact, portalOrderId: input.idempotencyKey }, input.idempotencyKey) as never; }
  renew(input: { fqdn: string; months: number; idempotencyKey: string }) { return this.call("renew", { fqdn: input.fqdn, months: input.months, portalOrderId: input.idempotencyKey }, input.idempotencyKey) as never; }
  release(input: { fqdn: string; idempotencyKey: string }) { return this.call("release", { fqdn: input.fqdn }, input.idempotencyKey) as never; }
  contactRebind(input: { fqdn: string; contact: never }) { return this.call("domain.contact.rebind", input) as never; }
  domainSuspendSet(input: { fqdn: string; suspended: boolean; reason?: string }) { return this.call("domain.suspend.set", input) as never; }
  whoisLookup(q: string) { return this.call("whois.lookup", { q }) as never; }
  zoneStatus(fqdn: string) { return this.call("zone.status", { fqdn }) as never; }
  zoneDnssecSet(fqdn: string, enabled: boolean) { return this.call("zone.dnssec.set", { fqdn, enabled }) as never; }
  recordsApply(fqdn: string, records: never) { return this.call("records.apply", { fqdn, records }) as never; }
  emailSend(input: { to: string; subject: string; body: string; fqdn?: string }) { return this.call("email.send", input) as never; }
  abuseReport(input: { fqdn: string; categories: string[]; description: string; evidenceUrls?: string[]; email: string; locale?: string; portalTicketId: string }) {
    return this.call("abuse.report", { ...input, _portalTicketId: input.portalTicketId }) as never;
  }
  abuseStatus(reportId: string) { return this.call("abuse.status", { reportId }) as never; }
}

export async function buildServices(env: Env): Promise<Services> {
  const cached = bundles.get(env as unknown as object);
  if (cached) return cached;

  // Test adapter: the sqlite-backed binding carries an instance marker — the
  // same schema runs on better-sqlite3 with no workerd (test/adapters.ts).
  const marked = (env.DB as unknown as { __registrySqlite?: Db }).__registrySqlite;
  const db = marked ?? getD1Db(env.DB);
  const cache = new Cache(new KvCache(env.CACHE));
  const bus = new EventBus();

  const settings = createSettingsService(db);
  const audit = createAuditService(db);
  const users = createUsersService(db);
  const invites = createInvitesService(db);
  const points = createPointsService(db);
  const holders = createHoldersService(db);

  const gateway = new LazyGatewayClient(async () => {
    const cfg = await settings.getAll([SettingKeys.gatewayUrl, SettingKeys.gatewaySecret]);
    return { url: cfg[SettingKeys.gatewayUrl] ?? "", secret: cfg[SettingKeys.gatewaySecret] ?? "" };
  });

  const suffixes = createSuffixesService(db, gateway, cache);
  const domains = createDomainsService(db, { bus, points, suffixes, holders, gateway, audit, perUserCapDefault: 10 });
  const dns = createDnsService(db, { bus, gateway });
  const transfers = createTransfersService(db, { bus, gateway, holders, audit });
  const abuse = createAbuseService(db, {
    bus,
    gateway,
    audit,
    turnstileVerifier: env.TURNSTILE_SECRET ? new CloudflareTurnstile(env.TURNSTILE_SECRET) : turnstileDisabled,
  });
  const auth = createAuthService(db, { bus, users, invites, audit });
  const admin = createAdminService(db, {
    bus,
    users,
    invites,
    points,
    gateway,
    audit,
    sessions: auth.sessions,
    suffixes: { addReserved: suffixes.addReserved, removeReserved: suffixes.removeReserved, setEnabled: suffixes.setEnabled },
  });
  const webhook = createWebhookService(db, bus);

  const oauthProviders: OAuthProvider[] = [];
  if (env.OAUTH_GITHUB_CLIENT_ID && env.OAUTH_GITHUB_CLIENT_SECRET) {
    oauthProviders.push(new GitHubProvider(env.OAUTH_GITHUB_CLIENT_ID, env.OAUTH_GITHUB_CLIENT_SECRET));
  }
  if (env.OAUTH_GOOGLE_CLIENT_ID && env.OAUTH_GOOGLE_CLIENT_SECRET) {
    oauthProviders.push(new GoogleProvider(env.OAUTH_GOOGLE_CLIENT_ID, env.OAUTH_GOOGLE_CLIENT_SECRET));
  }

  const services: Services = {
    env, db, cache, bus,
    queue: new D1Queue(db),
    settings, audit, gateway, webhook, users, invites, points, holders,
    suffixes, domains, dns, transfers, abuse, auth, admin, oauthProviders,
    turnstileVerifier: env.TURNSTILE_SECRET ? new CloudflareTurnstile(env.TURNSTILE_SECRET) : turnstileDisabled,
  };
  bundles.set(env as unknown as object, services);
  return services;
}

/** Wire the webhook → dns/zones listeners (Kernel assembly step). */
const listenersWired = new WeakSet<object>();
function registerListeners(s: Services): void {
  if (listenersWired.has(s.bus as unknown as object)) return; // bus lives per-env bundle: wire once
  listenersWired.add(s.bus as unknown as object);
  registerPointsListeners(s.bus, s.points, s.settings);
  s.bus.on("dns.zone.status.changed", async (e) => {
    const p = e.payload as { fqdn: string; syncStatus: string; suspended: boolean; reason: string | null };
    await s.dns.applyZoneStatus(p.fqdn, p.syncStatus, p.suspended, p.reason);
  });
  s.bus.on("abuse.updated", async (e) => {
    const p = e.payload as { reportId: string; status: string; handlingNote: string | null };
    await s.abuse.applyRegistryStatus(p.reportId, p.status, p.handlingNote);
  });
  // inbound webhook mirror events (re-emitted by modules/gateway/webhook) —
  // apply registry-authoritative status to the portal mirror, no re-echo
  const mirror: { event: "domain.suspended" | "domain.reactivated" | "domain.expired" | "domain.released"; status: "suspended" | "active" | "expired" | "released" }[] = [
    { event: "domain.suspended", status: "suspended" },
    { event: "domain.reactivated", status: "active" },
    { event: "domain.expired", status: "expired" },
    { event: "domain.released", status: "released" },
  ];
  for (const m of mirror) {
    s.bus.on(m.event, async (e) => {
      const p = e.payload as { fqdn: string };
      await s.domains.applyMirrorStatus(p.fqdn, m.status);
    });
  }
}

export function createApp(): App {
  const app: App = new Hono<{ Bindings: Env; Variables: AppVars }>();

  app.use("*", securityHeaders);
  app.use("*", async (c, next) => {
    const s = await buildServices(c.env);
    registerListeners(s);
    const requestId = crypto.randomUUID();
    const user = await loadSessionUser(s, c.req.header("cookie"));
    c.set("requestId", requestId);
    c.set("user", user);
    c.set("locale", detectLocale(c.req.header("accept-language")));
    c.set("cache", s.cache);
    c.set("bus", s.bus);
    c.set("turnstileVerifier", s.turnstileVerifier);
    await next();
  });

  // CSRF mitigation (docs/PLAN.md §6): state-changing /api requests must be
  // JSON — cross-site form posts cannot set this content type. Signout is
  // exempt (idempotent logout, safe from CSRF by construction).
  app.use("*", async (c, next) => {
    const method = c.req.method.toUpperCase();
    const path = new URL(c.req.url).pathname;
    if (path.startsWith("/api/") && ["POST", "PATCH", "PUT", "DELETE"].includes(method) && path !== "/api/auth/signout") {
      if ((c.req.header("content-type") ?? "").toLowerCase().split(";")[0] !== "application/json") {
        return fail(c, new AppError("bad_request", "content-type must be application/json"));
      }
    }
    return next();
  });

  // first-run gate: wizard routes + auth + internal stay reachable; everything
  // else renders the maintenance notice until the wizard completes
  app.use("*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    if (path === "/login" || path.startsWith("/setup") || path.startsWith("/auth") || path.startsWith("/internal") || path.startsWith("/api/setup") || path.startsWith("/api/auth") || path.startsWith("/api/me")) {
      return next();
    }
    const s = await buildServices(c.env);
    if (!(await s.settings.isWizardCompleted())) {
      const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
      if (path.startsWith("/api/")) return fail(c, new AppError("setup_required", "first-run setup in progress"));
      // during first run the only user that can exist is the seeded admin —
      // send a logged-in visitor straight to the wizard instead of a dead end
      if (c.get("user")) return c.redirect("/setup");
      return page(c, renderLandingPage({ brand, locale: c.get("locale"), setupMode: true, user: null, dict: null, suffixes: [], stats: null }), 503);
    }
    return next();
  });

  // global error boundary (docs/ARCHITECTURE.md §1: AppError → envelope; unknown → 500, no stack leak)
  app.onError((err, c) => {
    if (new URL(c.req.url).pathname.startsWith("/api/") || new URL(c.req.url).pathname.startsWith("/internal")) {
      return fail(c, err);
    }
    const { status, body } = toEnvelope(err);
    // DEBUG_ERRORS=1 (temp diagnostic) surfaces the underlying message on the
    // HTML error card; never enable in steady state.
    const message = (c.env as { DEBUG_ERRORS?: string }).DEBUG_ERRORS === "1" && err instanceof Error
      ? `${body.error.message} — ${err.message}`
      : body.error.message;
    return page(c, `<div class="card"><h1>${body.error.code}</h1><p>${message}</p><p><a href="/">← back</a></p></div>`, status as 200);
  });

  mountPublicRoutes(app);
  mountAuthRoutes(app);
  mountDashboardRoutes(app);
  mountAdminRoutes(app);
  mountInternalRoutes(app);
  mountSetupRoutes(app);

  app.notFound((c) => (new URL(c.req.url).pathname.startsWith("/api/") ? fail(c, new AppError("not_found")) : page(c, "<div class='card'><h1>404</h1></div>", 404)));
  app.get("/api/health", (c) => ok(c, { status: "ok", requestId: c.get("requestId") }));
  app.use("*", rateLimit("global", 3000, 60));
  return app;
}

async function loadSessionUser(s: Services, cookieHeader: string | undefined): Promise<SessionUser | null> {
  const token = readSessionCookie(cookieHeader);
  if (!token) return null;
  const userId = await s.auth.sessions.resolve(token);
  if (!userId) return null;
  const u = await s.users.findById(userId);
  if (!u || u.status === "deleted") return null;
  return { id: u.id, email: u.email, displayName: u.displayName, role: u.role, status: u.status };
}

export { verifyWebhookSignature, SESSION_COOKIE };
