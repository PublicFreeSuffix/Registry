# AGENTS.md — RegistryPortal Engineering Rules & AI-Assistant Onboarding (entry point)

This file is the single source of truth for engineering rules in this repository, and the **onboarding entry point for AI coding assistants (Claude Code / Copilot / WorkBuddy / any agent)**. Human contributors and AI assistants follow the same rules. Any code manipulation — adding, modifying, enhancing, refactoring, fixing — must comply with this file in full.

> Session startup path: read this file to build global context → load `docs/ARCHITECTURE.md` (layering details) and `docs/PLAN.md` (features/data/milestones) as the task requires → read `docs/PROTOCOL.md` when touching registry integration. **Never skip the docs and start guessing the architecture.**

## 1. What this project is (30-second context)

- An OEM (whitelabel) domain registry portal running on **Cloudflare Workers**: its own user system (OAuth + Turnstile + invite codes), its own points billing, its own DNS control plane.
- **Zero sharing** with the registry backend: no shared database, no shared login. The only channel is the HMAC gateway protocol (`docs/PROTOCOL.md`, 31 actions + outbound webhooks + the `x-registrar-delivery` idempotency ledger).
- **Zero email leg** (locked decision): domain lifecycle notifications are delivered by the registry directly to the WHOIS profile holder's mailbox; the portal implements no mail sending and does not accept external domains.
- Locked stack: TypeScript strict + Hono + Drizzle ORM + D1 + KV + Cron Triggers + Static Assets; pnpm; vitest; single-command `wrangler deploy`.

## 2. Repo map (target shape)

```
RegistryPortal/
├── AGENTS.md                  # this file (engineering rules entry)
├── README.md                  # project intro (human readers)
├── LICENSE                    # MIT
├── wrangler.toml              # Workers config (D1 + KV + Cron + nodejs_compat)
├── drizzle.config.ts          # drizzle-kit migrations config
├── src/
│   ├── core/                  # framework layer (business-agnostic; never embed business logic here)
│   │   ├── container.ts       #   service container + Binding keys (re-bindable capabilities)
│   │   ├── kernel.ts          #   HTTP Kernel: middleware, auth assertions, session constants
│   │   ├── events/            #   EventBus (typed emit/on) + event type catalog
│   │   ├── exceptions.ts      #   AppError hierarchy + REGISTRY_TERMINAL_CODES (unified envelope)
│   │   ├── response.ts        #   {ok,data} / {ok:false,error} response envelope single source
│   │   ├── db.ts              #   D1 + Drizzle instance + withTransaction (ALS) + cursor codec
│   │   ├── queue.ts           #   D1 persistent queue (claim/complete/fail, bounded retries)
│   │   └── cache.ts           #   KV cache helper (key conventions / TTL / getOrSet)
│   ├── modules/               # business modules (self-contained service layer; see "4. Module anatomy")
│   │   ├── auth/              #   OAuth providers + sessions + loginOrSignup (first-run bootstrap)
│   │   ├── users/             #   user profiles / bans
│   │   ├── invites/           #   invite codes / mutual rewards
│   │   ├── points/            #   points ledger (append-only; balance = SUM) + signup/invite listeners
│   │   ├── suffixes/          #   catalog mirror (portal price-authoritative) / availability / reserved labels
│   │   ├── holders/           #   WHOIS contact profiles (registry handle carrier)
│   │   ├── domains/           #   register / renew / release / mirror / reconciliation (order machine)
│   │   ├── dns/               #   records (BIND-lite batch) / NS / DNSSEC / zone status
│   │   ├── transfers/         #   intra-portal ownership transfer (registry rebind conveyance)
│   │   ├── abuse/             #   abuse reporting (anti-enumeration lookup codes)
│   │   ├── gateway/           #   registry gateway client (the ONLY outbound integration surface) + webhook consumption
│   │   ├── admin/             #   admin operations (ban cascade / adjustments / invites / audit queries)
│   │   ├── settings/          #   settings single source + Setup Wizard
│   │   └── audit/             #   audit log (append-only)
│   ├── routes/                # thin HTTP handlers grouped by surface (public/auth/dashboard/admin/internal/setup)
│   ├── views/                 # SSR page shells for the user console / admin console / pricing / docs (DOM-built client JS, no raw-HTML user data)
│   ├── pages.ts               # SSR pages (landing/setup; geotrus design tokens)
│   ├── ui.ts                  # layout/i18n/tokens shared by SSR
│   ├── helpers/               # generic helpers (id / hmac / time — stateless, no IO side effects)
│   ├── jobs/                  # Cron entries + queue workers (reconciliation / sweep / timeout reclaim)
│   ├── app.ts                 # service bundle assembly (per-env WeakMap) + middleware pipeline + listener wiring
│   └── index.ts               # Worker entry (fetch + scheduled cron drain)
├── migrations/                # drizzle-kit migrations (D1)
├── test/                      # vitest (unit + guard + e2e smoke, see "7")
└── docs/
    ├── PLAN.md                # plan (feature matrix / 13-table schema / state machines / M1–M5 / registry dependency audit)
    ├── ARCHITECTURE.md        # architecture deep dive (canonical; on conflict with this file, it wins)
    └── PROTOCOL.md            # gateway protocol v1 (31 actions / webhooks / idempotency)
```

**Current status: M1–M5 implemented** (full portal: auth/points/domains/DNS/admin/transfers + first-run wizard + e2e smoke). The map is the directory contract — changes require a task note and a same-commit update of this section.

## 3. Architectural invariants (hard red lines; violations get reworked)

1. **Event-driven decoupling**: cross-module business reactions **must** go through the EventBus (emit → listener). Module A must not import module B's internal service functions for side effects (explicitly declared public interfaces excepted, e.g. the `gateway` module). Events are a public contract: adding/renaming an event requires a same-commit update of `core/events/` and the event catalog in `docs/ARCHITECTURE.md`.
2. **Unified request management**: every HTTP entry passes through the Kernel middleware pipeline; route handlers only "parse input → call Action → return envelope". No business logic, no direct DB queries, no bare `Response.json` in handlers. All output goes through the `core/response.ts` envelope.
3. **Validation single source**: one zod Form Request schema per endpoint (`modules/x/schemas.ts`); handlers trust validated values. No scattered re-validation inside handlers.
4. **Centralized exceptions**: business failures always `throw new AppError(code, ...)`; the global handler maps them to the unified envelope. No try/catch swallowing in handlers, no hand-rolled error responses. The error-code closed set lives in `core/exceptions.ts`.
5. **SQL isolation**: SQL appears only inside module service files (`modules/x/service.ts` — this project merges the repository into the service layer by decision, guard-enforced); route handlers, pages, and jobs must not touch drizzle directly. Cross-module reads go through the owning module's public service methods.
6. **Single outbound surface**: every HTTP call to the registry lives in the `gateway` module (signing, idempotency keys, retries, error mapping all there); other modules call typed methods exposed by gateway. No hand-rolled fetches.
7. **Points ledger is append-only**: points changes only through the `points` module's ledger entry points (balance = ledger-derived). No module may write a balance column directly.
8. **No missing audit surface**: admin operations and points adjustments must land in the `audit` module (actor / action / target / reason), append-only.
9. **Settings single source**: brand name / contact email / abuse email / forum URL / Telegram / gateway keys etc. are always read through the `settings` module (written by the Setup Wizard). No hardcoding, no scattered reads.
10. **Container assembly**: module capabilities register into the container via ServiceProviders; consumers call `app().resolve()`. New replaceable capabilities (storage driver, queue driver, cache driver) must enter the container as interface + default implementation so third-party developers can re-bind.

## 4. Module anatomy

Every module is self-contained; the implemented shape (deviating from the original Laravel-file template by decision — repository merged into service, routes centralized):

```
src/modules/<name>/
├── service.ts       # domain layer: all SQL + use cases + bus.emit() (one public method = one use case)
├── listeners.ts     # (when subscribed) cross-module event handlers, wired at app.ts assembly
├── types.ts         # (when needed) module-local types / state maps
└── oauth.ts / sessions.ts / webhook.ts / client.ts  # (gateway/auth only) split by concern
```

HTTP handlers live centrally in `src/routes/<surface>.ts` and stay thin: parse (zod schema) → service call → envelope. Guard tests (test/guards.test.ts) enforce: no SQL in routes, single ledger/audit insert point, gateway-only fetch, settings-only key reads.

**How to add a business capability (standard flow)**:
1. Define the Form Request and output DTO in the target module's `schemas.ts`;
2. Add the Action in `actions.ts` (orchestration + transaction + `bus.emit()`);
3. Add SQL in `repositories.ts`;
4. Mount the route in `routes.ts` (through the Kernel middleware group: auth/limit etc.);
5. Cross-module reactions → subscribe in the reacting module's `listeners.ts`; never call another module directly inside the Action;
6. Add unit tests + guard anchors (see "7");
7. If the change touches events/error codes/tables: same-commit update of `core/events/`, `core/exceptions.ts`, `migrations/` and the relevant section of `docs/ARCHITECTURE.md`.

## 5. Event-driven conventions

- Event names: `<domain>.<past-tense-verb>` (`domain.registered`, `points.charged`, `dns.zone.status.changed`), semantically aligned with gateway webhook event names.
- Payloads: typed interfaces (single-sourced in `core/events/`); payloads must be self-contained (carry ids and all fields a listener needs; listeners never query the emitter back).
- Dispatch semantics: `emit` returns synchronously; listeners execute async via `ctx.waitUntil`. Listener failures are logged only and **never** affect the main flow (fail-open — same philosophy as the registry-side notification chain).
- Idempotency: listeners must be idempotent (events may be replayed); listeners with external side effects use the event id as the idempotency key.

## 6. Database & queue conventions

- Drizzle + D1; the schema single source aggregates in `src/db/schema.ts` (or per-module schema files aggregated there); migrations via drizzle-kit — **hand-written migrations must run generate for the snapshot in the same batch**.
- Unified DB helper: transaction helper (`withTransaction`), cursor pagination (no offset on large tables), audit-column auto-fill (created_at/updated_at), soft delete declared per table explicitly.
- Queues: D1 persistent queue table + Cron-driven (reconciliation/sweep/retry/timeout reclaim). Job handlers are idempotent, bounded per batch, retries capped; a job must not emit events that enqueue itself (no cycles).

## 7. Testing conventions

- vitest; three kinds of tests:
  - **Unit tests**: Service/pure-function behavior (points ledger, gateway signing/idempotency, BIND-lite parser);
  - **Guard tests**: string-anchor assertions against source code (compile-time sentinels for the architectural invariants) — e.g. assert route files contain no direct `db.` queries, points balance only flows through the ledger entry point, no `fetch(` outside the gateway module, transfers convey through `domain.contact.rebind`. **When the architecture gets broken, guard tests go red before humans notice.**
  - **e2e smoke** (test/e2e.smoke.test.ts): the full portal boots in Node (better-sqlite3 + Map-KV, stubbed gateway/OAuth via a fetch router) and every flow is driven over real HTTP — wizard gate → seeded admin → setup → pricing → invite signup → register → DNS → webhook → transfer → ban cascade → audit → UI surfaces (console/admin/pricing/docs) + account ops (zone export / bulk records / decommission guard / CSRF mitigation).
- Changes to shared layers (`core/`) must run the full test suite; business-module changes run their own module + guards.
- CI (after M1): lint + test + tsc --noEmit in parallel, build serially last.

## 8. Gateway integration guide (registry backend)

- Single source of truth: `docs/PROTOCOL.md` (31 actions, error envelope + terminal-code closed set, `x-registrar-delivery` idempotency ledger, outbound webhook event table).
- Portal-side implementation points: HMAC-SHA256(`${ts}.${body}`) verification fail-closed (no key configured = channel closed); idempotency keys via the ledger table (replays return the first result); webhook signature verification before rate limiting, `delivery_id` unique-constraint idempotency; **tolerate unknown events/error codes/extra fields** (the protocol evolves as additive minors).
- Reconciliation discipline: webhooks are incremental, `domain.list` is authoritative — a Cron job periodically compares status/expires_at/handle/hold projections in full and repairs drift. A lost webhook is not an incident; a mirror inconsistent with the authoritative state is.

## 9. Milestones & current status

- Status: **M1–M5 implemented** (2026-12-11): auth (first-run super_admin bootstrap + invite gate + Turnstile-gated login), points ledger (signup grant + mutual invite rewards), suffix catalog mirror (portal price-authoritative + 24h cron sync), holders/domains/DNS (order machine + webhook mirror + 6h reconciliation cron), admin surface (ban cascade / adjustments / audit / orders / holders / reserved labels / suffix toggle / manual renew-release), intra-portal transfers (registry `domain.contact.rebind` conveyance), Setup Wizard (six steps + gateway test connection + initial catalog sync), full user console + admin console UI (DOM-built client JS, XSS-by-construction), account center (sessions / points history / invites / OAuth bindings / decommission), visitor pricing + whitelabel docs pages + recent-registrations feed, e2e smoke (13-step full-flow over real HTTP).
- Verification chain: `npx tsc --noEmit` + `npx eslint src test` + `npx vitest run` (34 tests: unit + guard + e2e smoke) — all green before merging.
- The second-round registry integration gap analysis (5 new integrations: `suffix.catalog` / `domain.list` / `domain.contact.rebind` / `domain.suspend.set` / availability expansion) is in `docs/PLAN.md` §9 — implemented on both sides (portal consumes all five; registry gateway ships 31 actions).

## 10. Working discipline for AI coding assistants

1. **Understand the system before touching it**: at task start read this file and the relevant docs; grep all call sites and existing implementations; find a reusable abstraction before writing new code. Never blind-patch locally.
2. **Read before editing**: fully read the latest on-disk version of any file before changing it (never edit from memory or summaries); read every file in full for cross-file changes.
3. **Never break existing behavior**: before touching shared layers (`core/`, shared schemas), enumerate all callers and verify compatibility one by one.
4. **Reuse first**: use an abstraction if one exists; add the abstraction first if missing, then use it; identical logic in ≥2 places must be consolidated; magic values become constants.
5. **Same-batch updates**: when changing event catalogs/error codes/schemas/protocol semantics, update docs (ARCHITECTURE/PROTOCOL/PLAN) and guard tests in the same commit — a legal change = code + guards + docs, all three together.
6. **Task-boundary commit discipline**: commit all work of the previous task before starting a new one; branch naming `task/<yyyymmdd>-<slug>`; lint/test/tsc all green before merging.
7. **Honest delivery**: report failures as failures, skips as skips; declare any verification chain you did not run.
