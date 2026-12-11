/**
 * core/response.ts — unified response envelope single source
 * (docs/ARCHITECTURE.md §1): success `{ ok:true, data }`; failure
 * `{ ok:false, error:{ code, message, details? } }`. Route handlers never
 * hand-roll `Response.json`.
 */

import { toEnvelope } from "./exceptions";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

export function ok<T>(c: Context, data: T, status = 200): Response {
  return c.json({ ok: true, data }, status as ContentfulStatusCode);
}

export function fail(c: Context, err: unknown): Response {
  const { status, body } = toEnvelope(err);
  return c.json(body, status as ContentfulStatusCode);
}

/** HTML render passthrough (SSR pages bypass the JSON envelope). */
export function page(c: Context, html: string, status = 200): Response {
  return c.html(html, status as ContentfulStatusCode);
}
