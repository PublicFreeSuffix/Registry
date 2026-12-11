/**
 * modules/auth/oauth — replaceable OAuth provider contract (container
 * re-bindable, docs/ARCHITECTURE.md §3) + default GitHub/Google flows.
 * State nonce is validated by the routes layer (short-lived, single-use via
 * the cache driver). Portal is zero-email: profile email is taken from the
 * provider and never verified locally.
 */

export interface OAuthProfile {
  provider: "github" | "google";
  providerUid: string;
  email: string;
  displayName: string;
}

export interface OAuthProvider {
  readonly name: "github" | "google";
  authorizeUrl(state: string, redirectUri: string): string;
  /** exchange code → profile (throws AppError("oauth_state_invalid")-class failures via routes) */
  exchange(code: string, redirectUri: string): Promise<OAuthProfile>;
}

export class GitHubProvider implements OAuthProvider {
  readonly name = "github" as const;
  constructor(private clientId: string, private clientSecret: string) {}

  authorizeUrl(state: string, redirectUri: string): string {
    const u = new URL("https://github.com/login/oauth/authorize");
    u.searchParams.set("client_id", this.clientId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("scope", "read:user user:email");
    u.searchParams.set("state", state);
    return u.toString();
  }

  async exchange(code: string, redirectUri: string): Promise<OAuthProfile> {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ client_id: this.clientId, client_secret: this.clientSecret, code, redirect_uri: redirectUri }),
    });
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) throw new Error("github token exchange failed");
    const headers = { authorization: `Bearer ${tokenJson.access_token}`, accept: "application/vnd.github+json" };
    const [userRes, emailRes] = await Promise.all([
      fetch("https://api.github.com/user", { headers }),
      fetch("https://api.github.com/user/emails", { headers }),
    ]);
    const user = (await userRes.json()) as { id: number; login: string; name?: string };
    const emails = (await emailRes.json()) as { email: string; primary: boolean; verified: boolean }[];
    const email = emails.find((e) => e.primary && e.verified)?.email ?? emails[0]?.email ?? `${user.login}@users.noreply.github.com`;
    return { provider: this.name, providerUid: String(user.id), email, displayName: user.name || user.login };
  }
}

export class GoogleProvider implements OAuthProvider {
  readonly name = "google" as const;
  constructor(private clientId: string, private clientSecret: string) {}

  authorizeUrl(state: string, redirectUri: string): string {
    const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    u.searchParams.set("client_id", this.clientId);
    u.searchParams.set("redirect_uri", redirectUri);
    u.searchParams.set("response_type", "code");
    u.searchParams.set("scope", "openid email profile");
    u.searchParams.set("state", state);
    return u.toString();
  }

  async exchange(code: string, redirectUri: string): Promise<OAuthProfile> {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) throw new Error("google token exchange failed");
    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { authorization: `Bearer ${json.access_token}` },
    });
    const info = (await infoRes.json()) as { sub: string; email: string; name?: string };
    return { provider: this.name, providerUid: info.sub, email: info.email, displayName: info.name ?? info.email };
  }
}

/** Replaceable Turnstile verifier (default: Cloudflare siteverify; disabled when no secret). */
export interface TurnstileVerifier {
  verify(token: string | undefined, ip: string | null): Promise<boolean>;
}

export class CloudflareTurnstile implements TurnstileVerifier {
  constructor(private secret: string) {}
  async verify(token: string | undefined, ip: string | null): Promise<boolean> {
    if (!token) return false;
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: this.secret, response: token, remoteip: ip ?? undefined }),
    });
    const json = (await res.json()) as { success: boolean };
    return json.success === true;
  }
}

/** No-op verifier used when Turnstile is not configured (dev/test). */
export const turnstileDisabled: TurnstileVerifier = {
  async verify() {
    return true;
  },
};
