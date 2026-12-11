/**
 * core/container.ts — Laravel-style service container.
 *
 * Minimal registry keyed by string tokens; factories run lazily on resolve
 * (default: new instance per resolve — use `{ singleton: true }` for
 * isolate-lifetime bindings). Module providers bind interfaces + default
 * implementations so third-party developers can re-bind without touching
 * business code (docs/ARCHITECTURE.md §3).
 */

export class Container {
  private factories = new Map<string, { factory: (c: Container) => unknown; singleton: boolean }>();
  private singletons = new Map<string, unknown>();

  register<T>(key: string, factory: (c: Container) => T, opts?: { singleton?: boolean }): void {
    if (this.factories.has(key)) throw new Error(`container: duplicate binding "${key}"`);
    this.factories.set(key, { factory: factory as (c: Container) => unknown, singleton: opts?.singleton ?? false });
  }

  singleton<T>(key: string, factory: (c: Container) => T): void {
    this.register(key, factory, { singleton: true });
  }

  /** Replace an existing binding (driver swap point — queue/cache/auth/turnstile). */
  rebind<T>(key: string, factory: (c: Container) => T, opts?: { singleton?: boolean }): void {
    this.factories.set(key, { factory: factory as (c: Container) => unknown, singleton: opts?.singleton ?? false });
    this.singletons.delete(key);
  }

  resolve<T>(key: string): T {
    const entry = this.factories.get(key);
    if (!entry) throw new Error(`container: unbound key "${key}"`);
    if (entry.singleton) {
      if (!this.singletons.has(key)) this.singletons.set(key, entry.factory(this));
      return this.singletons.get(key) as T;
    }
    return entry.factory(this) as T;
  }

  has(key: string): boolean {
    return this.factories.has(key);
  }
}

/** Well-known binding keys (single source; modules import these, never raw strings). */
export const Binding = {
  Env: "core.env",
  Db: "core.db",
  Cache: "core.cache",
  Queue: "core.queue",
  Bus: "core.bus",
  Settings: "settings.service",
  Audit: "audit.service",
  Gateway: "gateway.service",
  Points: "points.service",
  Auth: "auth.service",
  Domains: "domains.service",
  Dns: "dns.service",
  Suffixes: "suffixes.service",
  Transfers: "transfers.service",
  Abuse: "abuse.service",
  Admin: "admin.service",
  Turnstile: "auth.turnstile",
  OAuthRegistry: "auth.oauthRegistry",
  UiI18n: "ui.i18n",
} as const;

export type BindingKey = (typeof Binding)[keyof typeof Binding];
