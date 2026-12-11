/**
 * core/kernel.ts — HTTP Kernel: the unified middleware pipeline
 * (docs/ARCHITECTURE.md §0/§1). Route handlers stay thin (parse → Action →
 * envelope); everything cross-cutting lives here:
 *   errorBoundary → requestContext(+session) → securityHeaders → rateLimit
 * with requireUser/requireAdmin/requireSuperAdmin as per-route-group guards.
 */

import { Hono, type Context, type MiddlewareHandler } from "hono";
import type { Env } from "../config";
import { AppError } from "./exceptions";
import { sha256Hex } from "../helpers/hmac";
import { Cache, cacheKey } from "./cache";
import { clientIp } from "../lib/client-ip";
import type { Locale } from "../lib/i18n";
import type { EventBus } from "./events/bus";

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin" | "super_admin";
  status: "active" | "banned" | "deleted";
}

export interface AppVars {
  requestId: string;
  user: SessionUser | null;
  locale: Locale;
  cache: Cache;
  bus: EventBus;
  /** bound per-env (Cloudflare siteverify when TURNSTILE_SECRET is set, no-op otherwise) */
  turnstileVerifier: { verify(token: string | undefined, ip: string | null): Promise<boolean> } | null;
}

export type HonoEnv = { Bindings: Env; Variables: AppVars };
export type App = Hono<HonoEnv>;
export type Ctx = Context<HonoEnv>;
export type Middleware = MiddlewareHandler<HonoEnv>;

export const SESSION_COOKIE = "registry_session";

/** Session windows (docs/PLAN.md §2.2): 30 days absolute, 7 days idle. */
export const SESSION_ABSOLUTE_MS = 30 * 86_400_000;
export const SESSION_IDLE_MS = 7 * 86_400_000;

export const securityHeaders: Middleware = async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "same-origin");
};

export function rateLimit(bucket: string, limit: number, windowSeconds: number): Middleware {
  return async (c, next) => {
    const ip = clientIp(c.req.raw.headers, "local");
    const window = Math.floor(Date.now() / 1000 / windowSeconds);
    const count = await c.get("cache").increment(cacheKey("ratelimit", bucket, `${ip}:${window}`), windowSeconds);
    if (count > limit) throw new AppError("rate_limited", `too many ${bucket} requests, slow down`);
    await next();
  };
}

function assertActiveUser(c: Ctx): NonNullable<AppVars["user"]> {
  const user = c.get("user");
  if (!user) throw new AppError("unauthorized", "sign in required");
  if (user.status === "banned") throw new AppError("user_banned", "account banned");
  if (user.status === "deleted") throw new AppError("unauthorized", "account deleted");
  return user;
}

export const requireUser: Middleware = async (c, next) => {
  assertActiveUser(c);
  await next();
};

export const requireAdmin: Middleware = async (c, next) => {
  const user = assertActiveUser(c);
  if (user.role !== "admin" && user.role !== "super_admin") throw new AppError("admin_only", "insufficient role");
  await next();
};

export const requireSuperAdmin: Middleware = async (c, next) => {
  const user = assertActiveUser(c);
  if (user.role !== "super_admin") throw new AppError("super_admin_only", "insufficient role");
  await next();
};

/** Read the raw session token from the cookie header (null = anonymous). */
export function readSessionCookie(header: string | undefined): string | null {
  if (!header) return null;
  const m = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([A-Za-z0-9_-]+)`).exec(header);
  return m ? m[1]! : null;
}

/** Session token hash (stored only hashed — docs/PLAN.md §6). */
export function hashSessionToken(token: string): Promise<string> {
  return sha256Hex(token);
}
