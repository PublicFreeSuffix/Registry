# AGENTS.md — RegistryPortal Engineering Rules & AI-Assistant Onboarding (entry point)

This file is the single source of truth for engineering rules in this repository, and the **onboarding entry point for AI coding assistants (Claude Code / Copilot / WorkBuddy / any agent)**. Human contributors and AI assistants follow the same rules. Any code manipulation — adding, modifying, enhancing, refactoring, fixing — must comply with this file in full.

> Session startup path: read this file to build global context → load `docs/ARCHITECTURE.md` (layering details) and `docs/PLAN.md` (features/data/milestones) as the task requires → read `docs/PROTOCOL.md` when touching registry integration. **Never skip the docs and start guessing the architecture.**

## 1. What this project is (30-second context)

- An OEM (whitelabel) domain registry portal running on **Cloudflare Workers**: its own user system (OAuth + Turnstile + invite codes), its own points billing, its own DNS control plane.
- **Zero sharing** with the registry backend: no shared database, no shared login. The only channel is the HMAC gateway protocol (`docs/PROTOCOL.md`, 27 actions + outbound webhooks + the `x-registrar-delivery` idempotency ledger).
- **Zero email leg** (locked decision): domain lifecycle notifications are delivered by the registry directly to the WHOIS profile holder's mailbox; the portal implements no mail sending and does not accept external domains.
- Locked stack: TypeScript strict + Hono + Drizzle ORM + D1 + KV + Cron Triggers + Static Assets; pnpm; vitest; single-command `wrangler deploy`.

## 2. Repo map (target shape)

```
RegistryPortal/
├── AGENTS.md                  # this file (engineering rules entry)
├── README.md                  # project intro (human readers)
├── LICENSE                    # MIT
├── wrangler.toml              # Workers config (lands with M1)
├── src/
│   ├── core/                  # framework layer (business-agnostic; never embed business logic here)
│   │   ├── container.ts       #   service container + provider registration
│   │   ├── kernel.ts          #   HTTP Kernel: middleware pipeline orchestration
│   │   ├── router.ts          #   route assembly (Hono, mounted per module)
│   │   ├── events/            #   EventBus (typed emit/on) + event type catalog
│   │   ├── exceptions.ts      #   AppError hierarchy + global handler (unified envelope)
│   │   ├── response.ts        #   {ok,data} / {error,code} response envelope single source
│   │   ├── db.ts              #   D1 + Drizzle instance + transaction helper
│   │   ├── queue.ts           #   job queue abstraction (D1 persistent queue + Cron driver)
│   │   └── cache.ts           #   KV cache helper (key conventions / TTL / versioned keys)
│   ├── modules/               # business modules (self-contained; see "4. Module anatomy")
│   │   ├── auth/              #   OAuth (GitHub/Google/Cloudflare) + sessions + Turnstile
│   │   ├── users/             #   user profiles / bans
│   │   ├── invites/           #   invite codes / mutual rewards
│   │   ├── points/            #   points ledger (append-only) / charges / adjustments
│   │   ├── domains/           #   search / register / renew / release / transfer / holder profiles
│   │   ├── dns/               #   batch records / NS / DNSSEC / zone status / reconciliation
│   │   ├── gateway/           #   registry gateway client (the ONLY outbound integration surface)
│   │   ├── mail/              #   mail webhook consumption / event logging (no sending)
│   │   ├── admin/             #   admin operations (ban cascade / invites / adjustments / audit queries)
│   │   ├── settings/          #   settings single source + Setup Wizard
│   │   └── audit/             #   audit log (append-only)
│   ├── helpers/               # generic helpers (stateless, no IO-side effects)
│   ├── jobs/                  # Cron entries + queue workers (reconciliation / sweep / retry)
│   └── index.ts               # Worker entry (fetch/scheduled/queue assembly)
├── migrations/                # drizzle-kit migrations (D1)
├── test/                      # vitest (unit tests + guard tests, see "7")
└── docs/
    ├── PLAN.md                # plan (feature matrix / 13-table schema / state machines / M1–M5 / registry dependency audit)
    ├── ARCHITECTURE.md        # architecture deep dive (canonical; on conflict with this file, it wins)
    └── PROTOCOL.md            # gateway protocol v1 (27 actions / webhooks / idempotency)
```

**Current status: pre-M1 (docs only)**. When the M1 skeleton starts, directories land per this map; the map is the directory contract — changes require a task note and a same-commit update of this section.

## 3. Architectural invariants (hard red lines; violations get reworked)

1. **Event-driven decoupling**: cross-module business reactions **must** go through the EventBus (emit → listener). Module A must not import module B's internal service functions for side effects (explicitly declared public interfaces excepted, e.g. the `gateway` module). Events are a public contract: adding/renaming an event requires a same-commit update of `core/events/` and the event catalog in `docs/ARCHITECTURE.md`.
2. **Unified request management**: every HTTP entry passes through the Kernel middleware pipeline; route handlers only "parse input → call Action → return envelope". No business logic, no direct DB queries, no bare `Response.json` in handlers. All output goes through the `core/response.ts` envelope.
3. **Validation single source**: one zod Form Request schema per endpoint (`modules/x/schemas.ts`); handlers trust validated values. No scattered re-validation inside handlers.
4. **Centralized exceptions**: business failures always `throw new AppError(code, ...)`; the global handler maps them to the unified envelope. No try/catch swallowing in handlers, no hand-rolled error responses. The error-code closed set lives in `core/exceptions.ts`.
5. **SQL isolation**: SQL appears only in repositories (`modules/x/repositories.ts`); Services/Actions must not import drizzle directly. Cross-table reads go through repository composition or a dedicated query repository.
6. **Single outbound surface**: every HTTP call to the registry lives in the `gateway` module (signing, idempotency keys, retries, error mapping all there); other modules call typed methods exposed by gateway. No hand-rolled fetches.
7. **Points ledger is append-only**: points changes only through the `points` module's ledger entry points (balance = ledger-derived). No module may write a balance column directly.
8. **No missing audit surface**: admin operations and points adjustments must land in the `audit` module (actor / action / target / reason), append-only.
9. **Settings single source**: brand name / contact email / abuse email / forum URL / Telegram / gateway keys etc. are always read through the `settings` module (written by the Setup Wizard). No hardcoding, no scattered reads.
10. **Container assembly**: module capabilities register into the container via ServiceProviders; consumers call `app().resolve()`. New replaceable capabilities (storage driver, queue driver, cache driver) must enter the container as interface + default implementation so third-party developers can re-bind.

## 4. Module anatomy

Every module is self-contained; new modules follow this template:

```
src/modules/<name>/
├── routes.ts        # Hono sub-router: thin handlers (parse → Action → envelope)
├── schemas.ts       # zod Form Requests (single source for input/output DTOs)
├── actions.ts       # use-case layer (one public method = one use case; orchestrate service/repo + emit events)
├── services.ts      # domain logic (reusable across actions)
├── repositories.ts  # all SQL for this module (drizzle)
├── events.ts        # events emitted by this module + trigger-point constants
├── listeners.ts     # handlers for cross-module events subscribed (registered at Kernel assembly)
└── __tests__/       # unit tests + guard tests
```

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

- vitest; two kinds of tests:
  - **Unit tests**: Action/Service/pure-function behavior;
  - **Guard tests**: string-anchor assertions against source code (compile-time sentinels for the architectural invariants) — e.g. assert `routes.ts` contains no direct `db.` queries, points balance only flows through ledger entry points, no `fetch(` outside the gateway module. **When the architecture gets broken, guard tests go red before humans notice.**
- Changes to shared layers (`core/`) must run the full test suite; business-module changes run their own module + guards.
- CI (after M1): lint + test + tsc --noEmit in parallel, build serially last.

## 8. Gateway integration guide (registry backend)

- Single source of truth: `docs/PROTOCOL.md` (27 actions, error envelope + terminal-code closed set, `x-registrar-delivery` idempotency ledger, outbound webhook event table).
- Portal-side implementation points: HMAC-SHA256(`${ts}.${body}`) verification fail-closed (no key configured = channel closed); idempotency keys via the ledger table (replays return the first result); webhook signature verification before rate limiting, `delivery_id` unique-constraint idempotency; **tolerate unknown events/error codes/extra fields** (the protocol evolves as additive minors).
- Reconciliation discipline: webhooks are incremental, `domain.list` is authoritative — a Cron job periodically compares status/expires_at/handle/hold projections in full and repairs drift. A lost webhook is not an incident; a mirror inconsistent with the authoritative state is.

## 9. Milestones & current status

- Status: **pre-M1** (docs ready, no code yet).
- M1 skeleton → M2 commerce (holders/domains/points/invites/orders) → M3 DNS → M4 admin surface (ban cascade/audit) → M5 transfer/decommission/e2e/open-source packaging. Scope and the 13-table schema: `docs/PLAN.md`.
- The second-round registry integration gap analysis (5 new integrations: `suffix.catalog` / `domain.list` / `domain.contact.rebind` / `domain.suspend.set` / availability expansion) is in `docs/PLAN.md` §9 — verify registry-side availability before implementing.

## 10. Working discipline for AI coding assistants

1. **Understand the system before touching it**: at task start read this file and the relevant docs; grep all call sites and existing implementations; find a reusable abstraction before writing new code. Never blind-patch locally.
2. **Read before editing**: fully read the latest on-disk version of any file before changing it (never edit from memory or summaries); read every file in full for cross-file changes.
3. **Never break existing behavior**: before touching shared layers (`core/`, shared schemas), enumerate all callers and verify compatibility one by one.
4. **Reuse first**: use an abstraction if one exists; add the abstraction first if missing, then use it; identical logic in ≥2 places must be consolidated; magic values become constants.
5. **Same-batch updates**: when changing event catalogs/error codes/schemas/protocol semantics, update docs (ARCHITECTURE/PROTOCOL/PLAN) and guard tests in the same commit — a legal change = code + guards + docs, all three together.
6. **Task-boundary commit discipline**: commit all work of the previous task before starting a new one; branch naming `task/<yyyymmdd>-<slug>`; lint/test/tsc all green before merging.
7. **Honest delivery**: report failures as failures, skips as skips; declare any verification chain you did not run.
