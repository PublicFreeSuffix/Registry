/**
 * guard tests — compile-time sentinels for the architectural invariants
 * (AGENTS.md §3/§7): gateway is the only fetch surface, routes stay thin,
 * the points ledger has a single write entry point, events fail-open, and
 * the schema/table inventory matches docs/PLAN.md §4.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) walk(p, out);
    else if (f.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

describe("architecture guards", () => {
  const srcFiles = walk("src");

  it("no hand-rolled fetch( outside the gateway/auth oauth modules (single outbound surface)", () => {
    // exemptions: src/index.ts + src/node/* = runtime entry points; src/app/* +
    // src/components/* = Next.js layer (route bridges + client islands fetching
    // our own JSON API); routes/setup.ts probes the gateway on wizard save
    const offenders = srcFiles.filter((p) => {
      if (p.includes("modules/gateway/") || p.includes("modules/auth/oauth.ts") || p.includes("routes/setup.ts") || p === "src/index.ts" || p.includes("src/app/") || p.includes("src/components/") || p.includes("src/node/") || p === "src/lib/api-client.ts") return false;
      return /\bfetch\(/.test(read(p));
    });
    expect(offenders).toEqual([]);
  });

  it("route handlers contain no direct SQL (thin-handler invariant)", () => {
    const routeFiles = srcFiles.filter((p) => p.includes("src/routes/"));
    for (const p of routeFiles) {
      const src = read(p);
      // SQL only via services: forbid drizzle-style builder calls on db/tx handles
      expect(src, p).not.toMatch(/\b(db|tx)\.(select|insert|update|delete)\(/);
      expect(src, p).not.toMatch(/from\s+"\.\.\/db\/schema"/);
    }
  });

  it("points_ledger has exactly one insert site (append-only ledger entry point)", () => {
    const sites = srcFiles.filter((p) => read(p).includes("insert(pointsLedger)"));
    expect(sites).toEqual(["src/modules/points/service.ts"]);
  });

  it("audit_logs has exactly one insert site (append-only audit)", () => {
    const sites = srcFiles.filter((p) => read(p).includes("insert(auditLogs)"));
    expect(sites).toEqual(["src/modules/audit/service.ts"]);
  });

  it("event listeners fail-open (bus runner catches listener errors)", () => {
    const bus = read("src/core/events/bus.ts");
    expect(bus).toMatch(/\.catch\(\(err\) => console\.error/);
  });

  it("webhook signature verification happens before consumption (fail-closed)", () => {
    const internal = read("src/routes/internal.ts");
    expect(internal).toMatch(/verifyWebhookSignature\(/);
    expect(internal).toMatch(/64 \* 1024/);
    expect(internal).toMatch(/channel closed/);
  });

  it("schema inventory: 13 business tables + 2 infrastructure tables", () => {
    const schema = read("src/db/schema.ts");
    for (const t of [
      "users", "oauth_accounts", "sessions", "invite_codes", "points_ledger", "contacts",
      "suffixes", "reserved_labels", "orders", "domains", "dns_zones", "dns_records",
      "abuse_reports", "audit_logs", "settings", "gateway_deliveries", "jobs",
    ]) {
      expect(schema).toContain(`"${t}"`);
    }
  });

  it("session tokens are stored hashed only", () => {
    const sessions = read("src/modules/auth/sessions.ts");
    expect(sessions).toMatch(/hashSessionToken\(token\)/);
    expect(sessions).not.toMatch(/token,\s*$/m);
  });

  it("transfer conveyance goes through domain.contact.rebind (PLAN §9.3 re-route)", () => {
    const transfers = read("src/modules/transfers/service.ts");
    expect(transfers).toMatch(/contactRebind\(/);
    expect(transfers).not.toMatch(/"transfer\.(request|confirm)"/);
  });

  it("settings are read only through the settings service keys", () => {
    const keyFile = read("src/modules/settings/service.ts");
    expect(keyFile).toContain("SettingKeys");
    // no module reads gateway secret directly from the DB
    // the Next setup island renders the wizard FORM field ids (UI surface, not a read path)
    const offenders = srcFiles.filter((p) => {
      if (p.includes("modules/settings/") || p.includes("routes/") || p.includes("hono-app.ts") || p.includes("src/app/") || p.includes("src/components/")) return false;
      return /gateway\.secret|gatewaySecret/.test(read(p));
    });
    expect(offenders).toEqual([]);
  });

  it("no interactive SQL transactions anywhere (D1 rejects BEGIN — error 7500)", () => {
    // D1 has no BEGIN/COMMIT/SAVEPOINT: withTransaction flattens to a scoped
    // handle. Atomicity comes from conditional single-statement updates,
    // idempotency keys, append-only ledgers and the cron reconcilers — never
    // from drizzle's .transaction() (which would throw at runtime on D1).
    const offenders = srcFiles.filter((p) => /\.transaction\(/.test(read(p)));
    expect(offenders).toEqual([]);
  });
});
