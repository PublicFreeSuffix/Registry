/**
 * Next.js bridge: mount the existing Hono app (createApp) under /auth/* (OAuth start/callback/link — callback URL stability).
 * Same services, same middleware (session, CSRF, rate limit, first-run gate),
 * same envelope — only the HTTP front door changed to Next.js.
 */

import { createApp } from "../../../hono-app";
import { getEnv } from "../../../node/env";
import type { Env } from "../../../config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ctx = {
  waitUntil: (p: Promise<unknown>) => void p.catch((e) => console.error("[waitUntil]", e)),
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

// lazy singleton: never open the DB during `next build` module evaluation
let bridge: { app: ReturnType<typeof createApp>; env: Env } | null = null;
function getBridge() {
  if (!bridge) bridge = { app: createApp(), env: getEnv() };
  return bridge;
}

async function handler(req: Request): Promise<Response> {
  const { app, env } = getBridge();
  return (await app.fetch(req, env, ctx)) as Response;
}

export {
  handler as GET,
  handler as POST,
  handler as PUT,
  handler as PATCH,
  handler as DELETE,
  handler as OPTIONS,
  handler as HEAD,
};
