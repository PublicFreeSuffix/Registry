/**
 * helpers/hmac.ts — HMAC-SHA256 sign/verify for the `t=<ts>,v1=<hex>` wire
 * format (docs/PROTOCOL.md §2). WebCrypto is async-only; all call sites await.
 */

const encoder = new TextEncoder();

export async function signHmac(secret: string, ts: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${ts}.${body}`));
  return toHex(new Uint8Array(sig));
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyHmac(secret: string, ts: number, body: string, signature: string): Promise<boolean> {
  const expected = await signHmac(secret, ts, body);
  return timingSafeEqual(expected, signature);
}

/** Parse `t=...,v1=...`; null on shape mismatch (fail-closed callers). */
export function parseSignatureHeader(header: string | null | undefined): { ts: number; v1: string } | null {
  if (!header) return null;
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header);
  if (!m) return null;
  return { ts: parseInt(m[1]!, 10), v1: m[2]! };
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input));
  return toHex(new Uint8Array(digest));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
