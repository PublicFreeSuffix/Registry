/**
 * src/config.ts — bindings + secrets single source. Secrets live in wrangler
 * secrets (`.dev.vars` locally); an env value always wins over a settings
 * row (docs/PLAN.md §6: secrets never live in the DB — only non-secret wizard
 * content does).
 */

export type Env = {
  DB: D1Database;
  CACHE: KVNamespace;
  // optional secrets (wrangler secret put / .dev.vars)
  SESSION_SECRET?: string;
  OAUTH_GITHUB_CLIENT_ID?: string;
  OAUTH_GITHUB_CLIENT_SECRET?: string;
  OAUTH_GOOGLE_CLIENT_ID?: string;
  OAUTH_GOOGLE_CLIENT_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  PORTAL_ORIGIN?: string;
};

/** Resolve a secret: env binding first, settings row as fallback (non-secret dev path). */
export function resolveSecret(env: Env, settingsValue: string | null | undefined, envKey?: string): string | null {
  const record = env as unknown as Record<string, string | undefined>;
  if (envKey && record[envKey]) return record[envKey] || null;
  return settingsValue && settingsValue.length > 0 ? settingsValue : null;
}

export interface RuntimeConfig {
  sessionSecret: string;
  portalOrigin: string;
  turnstileSiteKey: string | null;
  turnstileSecret: string | null;
}
