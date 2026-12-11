/** routes/auth — OAuth start/callback + session lifecycle (docs/PLAN.md §2.2). */

import type { App } from "../core/kernel";
import { SESSION_COOKIE, SESSION_ABSOLUTE_MS, readSessionCookie, requireUser } from "../core/kernel";
import { ok } from "../core/response";
import { AppError } from "../core/exceptions";
import { cacheKey } from "../core/cache";
import { buildServices } from "../app";

const OAUTH_TTL_SECONDS = 600;

export function mountAuthRoutes(app: App): void {
  for (const provider of ["github", "google"]) {
    app.get(`/auth/${provider}/start`, async (c) => {
      const s = await buildServices(c.env);
      const p = s.oauthProviders.find((x) => x.name === provider);
      if (!p) throw new AppError("bad_request", `provider ${provider} not configured`);
      const state = crypto.randomUUID().replace(/-/g, "");
      const invite = c.req.query("invite") ?? "";
      await s.cache.putJson(cacheKey("auth", "state", state), { invite }, OAUTH_TTL_SECONDS);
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
      const stored = await s.cache.getJson<{ invite: string }>(cacheKey("auth", "state", state));
      await s.cache.delete(cacheKey("auth", "state", state)); // single-use state nonce
      if (!stored) throw new AppError("oauth_state_invalid", "state expired or replayed");
      const profile = await p.exchange(code, new URL(c.req.url).origin + `/auth/${provider}/callback`);
      const { userId, created } = await s.auth.loginOrSignup(profile, stored.invite || null);
      const session = await s.auth.sessions.create(userId);
      const origin = c.env.PORTAL_ORIGIN ?? new URL(c.req.url).origin;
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
}
