/**
 * src/lib/client-ip.ts — single source for the real client IP behind reverse
 * proxies (Cloudflare, nginx, Caddy…). Header priority:
 *
 *   1. CF-Connecting-IP      — Cloudflare edge (authoritative when present)
 *   2. True-Client-IP        — Cloudflare Enterprise / Akamai
 *   3. X-Real-IP             — nginx `proxy_set_header X-Real-IP`
 *   4. X-Forwarded-For       — first valid public IP in the chain
 *   5. fallback              — direct connection address (caller-provided)
 *
 * Security note: headers are only trustworthy when every hop in front is
 * controlled (CF/our own nginx). We take the *first* XFF entry because the
 * left-most value is what the nearest trusted proxy saw as the client — but
 * never blindly trust when the request also carries CF-Connecting-IP, which
 * always wins. Plain localhost/loopback hops inside XFF are skipped.
 */

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6 = /^(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}$/i;

function looksLikeIp(v: string): boolean {
  return IPV4.test(v) || IPV6.test(v);
}

function isLoopback(v: string): boolean {
  return v === "127.0.0.1" || v === "::1" || v.startsWith("127.");
}

export function clientIp(headers: Headers, fallback: string | null = null): string | null {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf && looksLikeIp(cf)) return cf;

  const tc = headers.get("true-client-ip")?.trim();
  if (tc && looksLikeIp(tc)) return tc;

  const xr = headers.get("x-real-ip")?.trim();
  if (xr && looksLikeIp(xr)) return xr;

  const xff = headers.get("x-forwarded-for");
  if (xff) {
    for (const part of xff.split(",")) {
      const v = part.trim();
      if (v && looksLikeIp(v) && !isLoopback(v)) return v;
    }
  }
  return fallback;
}
