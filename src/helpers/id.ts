/** helpers/id.ts — id/token primitives (crypto-random, no deps). */

const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/1/I/O — human-readable

export function newId(prefix: string, size = 18): string {
  return `${prefix}_${randomToken(size)}`;
}

export function randomToken(size: number): string {
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

/** Invite code shape `XXXX-XXXX` (docs/PLAN.md §5). */
export function newInviteCode(): string {
  const t = randomToken(8);
  return `${t.slice(0, 4)}-${t.slice(4)}`;
}

/** Two-factor abuse lookup code (shown once in-site). */
export function newLookupCode(): string {
  return randomToken(12);
}

/** URL-safe state nonce for OAuth flows (CSRF). */
export function newStateNonce(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
