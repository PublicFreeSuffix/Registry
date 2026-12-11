/**
 * src/lib/server.ts — server-component data access: the same services bundle
 * used by the Hono API, reached directly (no HTTP hop) from Next server
 * components. Session resolution mirrors hono-app.ts loadSessionUser.
 */

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { buildServices, type Services } from "../hono-app";
import { SESSION_COOKIE, type SessionUser } from "../core/kernel";
import { getEnv } from "../node/env";
import { detectLocale, isLocale, DEFAULT_LOCALE, LOCALE_COOKIE, type Locale } from "./i18n";

export async function getServices(): Promise<Services> {
  return buildServices(getEnv());
}

/** Locale resolution order: explicit cookie > Accept-Language > English. */
export async function currentLocale(): Promise<Locale> {
  const [jar, h] = await Promise.all([cookies(), headers()]);
  const cookieVal = jar.get(LOCALE_COOKIE)?.value;
  if (isLocale(cookieVal)) return cookieVal;
  return detectLocale(h.get("accept-language") ?? undefined);
}

/** Resolve the session user from the request cookie jar (null = anonymous). */
export async function getSessionUser(s: Services): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const userId = await s.auth.sessions.resolve(token);
  if (!userId) return null;
  const u = await s.users.findById(userId);
  if (!u || u.status === "deleted") return null;
  return { id: u.id, email: u.email, displayName: u.displayName, role: u.role, status: u.status };
}

/** Page-level guard: bounce anonymous visitors to /login. */
export async function requireSession(s: Services): Promise<SessionUser> {
  const user = await getSessionUser(s);
  if (!user) redirect("/login");
  return user;
}

export function isAdmin(user: SessionUser): boolean {
  return user.role === "admin" || user.role === "super_admin";
}
