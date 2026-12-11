"use client";

/** Envelope-aware client for the Hono JSON API mounted under /api. */
export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const opt: RequestInit = { method, headers: {} };
  if (body !== undefined) {
    opt.headers = { "content-type": "application/json" };
    opt.body = JSON.stringify(body);
  }
  const res = await fetch(path, opt);
  let j: { ok?: boolean; data?: T; error?: { code?: string; message?: string } };
  try {
    j = await res.json();
  } catch {
    throw { code: "bad_response", message: `HTTP ${res.status}` };
  }
  if (!j.ok) throw j.error ?? { code: "bad_response", message: `HTTP ${res.status}` };
  return j.data as T;
}

export function errText(e: unknown): string {
  const err = e as { code?: string; message?: string };
  return (err?.code ?? "error") + (err?.message ? ` — ${err.message}` : "");
}
