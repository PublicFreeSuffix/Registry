# RegistryPortal

**A whitelabel domain registry portal built to run on Cloudflare Workers.**
Event-driven, modular, Laravel-inspired layered architecture.

> Status: **M1–M5 implemented** (full portal code + tests; deployment targets a Cloudflare Workers account via `wrangler deploy`)

## What is this

RegistryPortal is a **standalone portal** deployed outside the registry backend: its own user system, its own points-based billing, its own DNS control plane — connected to the registry through an HMAC-signed gateway protocol (`docs/PROTOCOL.md`). No shared database, no shared login. The deployment footprint is a set of Cloudflare Workers resources (Worker + D1 + KV + Cron Triggers + Static Assets); one `wrangler deploy` command takes it live.

Core capabilities:

- **Independent user system**: GitHub / Google / Cloudflare OAuth sign-in + Turnstile abuse protection, invite-code registration
- **Points billing**: points deducted for registration/renewal, mutual invite rewards, admin adjustments; the portal is price-authoritative (portal sets its own prices; the registry waives its billing for gateway registrations)
- **Full domain lifecycle**: search (premium/reserved semantics), registration (multi-holder profiles), renewal, revival within the grace window, release (with the 365-day cooldown surfaced), intra-portal transfers
- **DNS control plane**: batch record management (full desired-state convergence), NS changes, DNSSEC, zone status (suspend/resume) and reconciliation
- **Operations**: admin user/domain bans (registry-level cascade), invite management, audit log, abuse reporting, Setup Wizard (brand name / contact email / abuse email / forum / Telegram / gateway keys)
- **Zero email leg**: domain lifecycle notifications are delivered by the registry directly to the WHOIS profile (handle) holder's mailbox; the portal sends no email

## Architecture

Event-driven with Laravel-inspired abstraction layers (see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

- **HTTP Kernel middleware pipeline** (mirrors Laravel's HTTP Kernel): auth / rate limiting / Turnstile / session all pass through one gate; route handlers stay thin
- **Form Request validation layer**: zod schemas as the single source, unified response envelope `{ok, data}` / `{error, code}`
- **Service container + ServiceProviders**: lightweight DI; every capability is resolved through the container and can be re-bound by third-party developers
- **Event bus**: typed EventBus (`domain.registered`, `points.charged`, …), modules stay decoupled, listeners run async via `waitUntil`
- **Repository / Action layering**: all SQL is isolated in repositories, use cases live in Actions/Services, one unified DB helper (transactions, cursor pagination, audit columns)
- **Job queue abstraction**: D1-backed persistent queue + Cron-driven, swappable driver; **unified helper library** (id / time / retry / hmac / result)

Modular development (mirroring Laravel's modular partitioning): `auth / users / invites / points / suffixes / holders / domains / dns / transfers / abuse / gateway / admin / settings / audit` — each module is a self-contained service layer; HTTP handlers stay thin in `src/routes/` (parse → service call → envelope). **Adding a capability = adding a method inside a module service + a thin route; the framework layer stays untouched.** Guard tests (`test/guards.test.ts`) enforce the invariants at all times.

## Quickstart

```bash
pnpm install                # deps (approve native builds if prompted: better-sqlite3 / esbuild / workerd)
npx drizzle-kit generate    # only when you change src/db/schema.ts (migrations snapshot)
npx vitest run              # 34 tests: unit + guard + 13-step e2e smoke (Node, no workerd needed)
npx tsc --noEmit && npx eslint src test
npx wrangler deploy         # real deploy: set D1/KV bindings in wrangler.toml first
```

The e2e smoke boots the entire portal in Node (better-sqlite3 with the same migrations + a Map-backed KV; the registry gateway and OAuth providers are stubbed behind a fetch router) and drives every flow over real HTTP — first-run wizard → seeded super_admin → suffix pricing → invite signup → domain registration → DNS → webhook mirror → transfer → ban cascade → audit → UI surfaces (user console / admin console / pricing / docs) + account operations (zone export, bulk records, decommission guard, CSRF mitigation).

## Docs

| Document | Contents |
|---|---|
| [AGENTS.md](AGENTS.md) | **Entry point for AI coding assistants**: repo map, architectural invariants, how to add modules/events, coding conventions |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture deep dive: layering model, request lifecycle, event catalog, DB helper, queues and caching |
| [docs/PLAN.md](docs/PLAN.md) | Full plan: feature matrix, 13-table D1 schema, state machines, security design, milestones M1–M5, registry dependency audit |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | Portal ↔ registry HMAC gateway protocol v1 (31 actions + outbound webhooks + idempotency ledger) |

## Contributing

PRs are welcome. Read [AGENTS.md](AGENTS.md) first — it is the working contract for both humans and AI coding assistants.

## License

[MIT](LICENSE) © PublicFreeSuffix
