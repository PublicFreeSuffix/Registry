# RegistryPortal

**A whitelabel domain registry portal built to run on Cloudflare Workers.**
Event-driven, modular, Laravel-inspired layered architecture.

> Status: **planning / pre-M1** (architecture and protocol docs first; the code skeleton lands with M1)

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

Modular development (mirroring Laravel's modular partitioning): `auth / users / invites / points / domains / dns / gateway / mail / admin / settings / audit` — each module is self-contained with routes + schemas + services + repositories + events + listeners. **Adding a capability = adding files inside a module; the framework layer stays untouched.**

## Docs

| Document | Contents |
|---|---|
| [AGENTS.md](AGENTS.md) | **Entry point for AI coding assistants**: repo map, architectural invariants, how to add modules/events, coding conventions |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Architecture deep dive: layering model, request lifecycle, event catalog, DB helper, queues and caching |
| [docs/PLAN.md](docs/PLAN.md) | Full plan: feature matrix, 13-table D1 schema, state machines, security design, milestones M1–M5, registry dependency audit |
| [docs/PROTOCOL.md](docs/PROTOCOL.md) | Portal ↔ registry HMAC gateway protocol v1 (27 actions + outbound webhooks + idempotency ledger) |

## Contributing

PRs are welcome. Read [AGENTS.md](AGENTS.md) first — it is the working contract for both humans and AI coding assistants.

## License

[MIT](LICENSE) © PublicFreeSuffix
