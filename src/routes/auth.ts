/** routes/auth — OAuth start/callback + session lifecycle (docs/PLAN.md §2.2). */

import type { App } from "../core/kernel";
import { SESSION_COOKIE, SESSION_ABSOLUTE_MS, readSessionCookie, requireUser } from "../core/kernel";
import { ok } from "../core/response";
import { AppError } from "../core/exceptions";
import { cacheKey } from "../core/cache";
import { buildServices } from "../hono-app";
import { clientIp } from "../lib/client-ip";

const OAUTH_TTL_SECONDS = 600;

export function mountAuthRoutes(app: App): void {
  for (const provider of ["github", "google"]) {
    app.get(`/auth/${provider}/start`, async (c) => {
      const s = await buildServices(c.env);
      const p = s.oauthProviders.find((x) => x.name === provider);
      if (!p) throw new AppError("bad_request", `provider ${provider} not configured`);
      // Turnstile human check before the OAuth hop (docs/PLAN.md §2.2); when no
      // secret is configured the verifier is the no-op disabled default.
      const verifier = c.get("turnstileVerifier");
      const token = c.req.query("turnstile");
      if (verifier && !(await verifier.verify(token, clientIp(c.req.raw.headers)))) {
        throw new AppError("forbidden", "human verification failed");
      }
      const state = crypto.randomUUID().replace(/-/g, "");
      const invite = c.req.query("invite") ?? "";
      await s.cache.putJson(cacheKey("auth", "state", state), { invite, mode: "login" }, OAUTH_TTL_SECONDS);
      const origin = c.env.PORTAL_ORIGIN ?? new URL(c.req.url).origin;
      return c.redirect(p.authorizeUrl(state, `${origin}/auth/${provider}/callback`));
    });

    /** Link an additional provider identity to the signed-in account. */
    app.get(`/auth/${provider}/link`, requireUser, async (c) => {
      const s = await buildServices(c.env);
      const p = s.oauthProviders.find((x) => x.name === provider);
      if (!p) throw new AppError("bad_request", `provider ${provider} not configured`);
      const state = crypto.randomUUID().replace(/-/g, "");
      await s.cache.putJson(cacheKey("auth", "state", state), { mode: "link" }, OAUTH_TTL_SECONDS);
      const origin = c.env.PORTAL_ORIGIN ?? new URL(c.req.url).origin;
      return c.redirect(p.authorizeUrl(state, `${origin}/auth/${provider}/callback`));
    });

    app.get(`/auth/${provider}/callback`, async (c) => {
      const s = await buildServices(c.env);
      const p = s.oauthProviders.find((x) => x.name === provider);
      if (!p) throw new AppError("bad_request", `provider ${provider} not configured`);
      const code = c.req.query("code");
      const state = c.req.query("state");
      if (!code || !state) throw new AppError("oauth_state_invalid", "missing code/state");
      const stored = await s.cache.getJson<{ invite: string; mode: string }>(cacheKey("auth", "state", state));
      await s.cache.delete(cacheKey("auth", "state", state)); // single-use state nonce
      if (!stored) throw new AppError("oauth_state_invalid", "state expired or replayed");
      const profile = await p.exchange(code, new URL(c.req.url).origin + `/auth/${provider}/callback`);
      const origin = c.env.PORTAL_ORIGIN ?? new URL(c.req.url).origin;
      if (stored.mode === "link") {
        const current = c.get("user");
        if (!current) return c.redirect(`${origin}/login?error=link_session_required`);
        try {
          await s.auth.linkAccount(current.id, profile);
        } catch (err) {
          const msg = err instanceof AppError ? err.code : "link_failed";
          return c.redirect(`${origin}/dashboard?error=${encodeURIComponent(msg)}`);
        }
        return c.redirect(`${origin}/dashboard`);
      }
      const { userId, created } = await s.auth.loginOrSignup(profile, stored.invite || null);
      const session = await s.auth.sessions.create(userId);
      c.header(
        "set-cookie",
        `${SESSION_COOKIE}=${session.token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_ABSOLUTE_MS / 1000)}`,
      );
      void created;
      return c.redirect(`${origin}/dashboard`);
    });
  }

  app.post("/api/auth/signout", async (c) => {
    const s = await buildServices(c.env);
    const token = readSessionCookie(c.req.header("cookie"));
    if (token) await s.auth.sessions.revokeByToken(token);
    c.header("set-cookie", `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
    return c.redirect("/");
  });

  app.get("/api/me", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const user = c.get("user")!;
    return ok(c, {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      balance: await s.points.balance(user.id),
    });
  });

  app.get("/api/me/sessions", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { sessions: await s.auth.sessions.listForUser(c.get("user")!.id) });
  });

  app.post("/api/me/sessions/:id/revoke", requireUser, async (c) => {
    const s = await buildServices(c.env);
    await s.auth.sessions.revokeById(c.get("user")!.id, c.req.param("id"));
    return ok(c, { ok: true });
  });

  app.post("/api/me/sessions/revoke-all", requireUser, async (c) => {
    const s = await buildServices(c.env);
    await s.auth.sessions.revokeAllForUser(c.get("user")!.id);
    c.header("set-cookie", `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
    return ok(c, { ok: true });
  });

  /* ------------------------- account center (bindings / decommission) ------------------------- */

  app.get("/api/me/bindings", requireUser, async (c) => {
    const s = await buildServices(c.env);
    return ok(c, { bindings: await s.auth.listBindings(c.get("user")!.id) });
  });

  app.post("/api/me/bindings/unlink", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const body = (await c.req.json()) as { bindingId?: string };
    if (!body.bindingId) throw new AppError("bad_request", "bindingId required");
    await s.auth.unlinkBinding(c.get("user")!.id, body.bindingId);
    return ok(c, { ok: true });
  });

  /** Decommission (docs/PLAN.md §3.8): zero domains held + double confirmation. */
  app.post("/api/me/decommission", requireUser, async (c) => {
    const s = await buildServices(c.env);
    const body = (await c.req.json()) as { confirm?: boolean };
    if (body.confirm !== true) throw new AppError("audit_required", "decommission requires double confirmation");
    const user = c.get("user")!;
    const held = await s.users.countDomains(user.id);
    if (held > 0) throw new AppError("decommission_blocked", `account still holds ${held} domain(s) — release them first`);
    await s.users.markDeleted(user.id);
    await s.auth.sessions.revokeAllForUser(user.id);
    await s.audit.record({ actorId: user.id, action: "user.decommissioned", targetType: "user", targetId: user.id });
    c.header("set-cookie", `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
    return ok(c, { ok: true });
  });
}
