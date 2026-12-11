# ARCHITECTURE — RegistryPortal Architecture Deep Dive (canonical)

> This file is the source of truth for the architecture: on conflict with README/AGENTS.md, this file wins; when revising it, update the matching AGENTS.md sections in the same commit.

## 0. Design philosophy: what we borrow from Laravel

RegistryPortal runs on Cloudflare Workers (no long-lived Node process, no filesystem, request-scoped lifetime), so Laravel cannot be copied literally — but we **borrow its layering and engineering concepts** for the same goal: **every system capability is abstracted so third-party developers (including AI coding assistants) learn one set of conventions and can build and integrate immediately.**

| Laravel concept | RegistryPortal counterpart | Location |
|---|---|---|
| HTTP Kernel + middleware pipeline | `core/kernel.ts`: security headers / request context / first-run wizard gate / auth assertions / rate limiting | `core/kernel.ts` + `app.ts` pipeline |
| Form Request | zod schema per endpoint, single source (imported by thin route handlers) | `modules/*/service.ts` schema exports |
| Service Container | per-env service bundle (WeakMap) assembled in `app.ts`; Binding keys re-bindable | `core/container.ts` + `app.ts` |
| Service Provider | module service factories wired at bundle assembly | `app.ts` buildServices |
| Events / Listeners | typed EventBus, module decoupling, listeners wired once per bundle | `core/events/` + `app.ts` registerListeners |
| Queues / Jobs | D1 persistent queue + Cron-driven, swappable driver interface (e.g. Cloudflare Queues) | `core/queue.ts` |
| Eloquent / DB facade | Drizzle + unified DB helper (transactions / cursor pagination / audit columns) | `core/db.ts` + `modules/*/service.ts` |
| Repository pattern | all SQL isolated in module service files (**repo merged into the service layer by decision**, guard-enforced); routes/pages/jobs contain zero SQL | `modules/*/service.ts` |
| Actions (single-command classes) | one public service method = one use case; orchestration + transaction + emit | `modules/*/service.ts` |
| Exceptions Handler | AppError hierarchy + global handler → unified error envelope | `core/exceptions.ts` |
| Helpers (global) | stateless pure-function helper library (id / hmac / time) | `helpers/` |
| Facades | typed bundle-resolved entry points (`gateway`, `points`, `settings`, …) | `core/container.ts` |
| Config / Settings | settings single source + Setup Wizard writes, typed reads | `modules/settings` |
| Rate limiting / ThrottleRequests | kernel middleware (KV counters) | `core/kernel.ts` |

## 1. Request lifecycle

```
Client
  → Worker fetch (src/index.ts)
    → Kernel.run(request)
        ① requestCtx assembly (request id / auth user / locale / db / env)
        ② global middleware chain (fixed order):
           errorBoundary → requestContext → securityHeaders
           → session → auth (optional per route group) → rateLimit → turnstile (per route group)
        ③ route matching (Hono, sub-routers mounted per module)
        ④ Form Request validation (zod parse; failure → 400 unified envelope)
        ⑤ route handler (thin): call Action → return envelope
    → global exception handler as backstop (AppError → {error,code}; unknown → 500 + log, no stack leak)
  → Response
```

**Unified response envelope** (single-sourced in `core/response.ts`):

- Success: `{ ok: true, data: ... }`
- Failure: `{ ok: false, error: { code, message, details? } }` — the error-code closed set lives in `core/exceptions.ts`, styled after the gateway protocol error codes (`bad_request` / `conflict` / `forbidden` / `not_found` / `rate_limited` plus domain codes like `insufficient_points`, `ns_authorization_required`).
- When the gateway module relays registry error envelopes it preserves terminal semantics (`docs/PROTOCOL.md` §3.1) and never re-translates domain codes.

## 2. Layering model and call rules

```
routes (thin handlers, src/routes/<surface>.ts)
  → zod schema parse (schema single-sourced in the owning module's service.ts)
    → module service method (use case: SQL + transaction + emit events)
      → core/db (Drizzle + D1, withTransaction flattening)

Cross-cutting: events (cross-module reactions) / queue (async jobs) / cache (KV) / audit / gateway (outbound registry calls)
```

Hard rules (AGENTS.md §3 governs in full; call-direction constraints listed here):

- Upper layers may call lower layers, never the reverse. Cross-module **horizontal** calls take exactly two paths: ① events (recommended, the decoupling default); ② an explicitly exported public interface of the target module (registered into the container in its `provider.ts`, semantically stable).
- `gateway` is the only outbound surface; the `points` ledger is append-only; `audit` is append-only; `settings` is the single source.

## 3. Service container

```ts
// core/container.ts — minimal registry (constants for the isolate's lifetime on Workers)
interface Container {
  register<T>(key, factory: (c: Container) => T, opts?: { singleton?: boolean }): void;
  resolve<T>(key): T;
}
```

- One `provider.ts` per module: `registerRoutes()`, `registerListeners(bus)`, `bindContainer(c)`.
- `src/index.ts` (Worker entry) assembles in order: container → core singletons (db/cache/queue/bus) → module providers → kernel.
- **Replaceable-point contract**: queue driver, cache driver, outbound mail delivery (webhook), OAuth providers, Turnstile verifier — all enter the container as `interface + default implementation` so third-party developers re-bind without touching business code.

## 4. Event-driven system

### 4.1 EventBus

```ts
// core/events/bus.ts
bus.emit(event: TypedEvent): void          // enqueue synchronously; listeners run async via waitUntil
bus.on(eventType, handler, opts?): void    // registered at Kernel assembly (called by module providers)
```

- Payloads are typed (`core/events/catalog.ts` single source) and **self-contained** (listeners never query the emitter back).
- Listener failures are fail-open (log only, never block); listeners are idempotent (events may replay; idempotency key = event id).
- Events are a public contract: adding/renaming an event requires a same-batch update of `catalog.ts`, the event catalog below, and relevant guard anchors.

### 4.2 Event catalog (v1 draft; grows as modules land)

| Family | Event | Emitter | Typical listeners |
|---|---|---|---|
| Users | `user.registered` | auth | invites (consume code), points (signup grant), audit |
| Users | `user.suspended` / `user.unbanned` | admin | domain cascade prompts, session revocation |
| Invites | `invite.consumed` / `invite.reward.issued` | invites / points | points posting, notification logging |
| Points | `points.charged` / `points.credited` / `points.adjusted` | points | audit, order state progression |
| Orders | `order.created` / `order.completed` / `order.failed` | domains | points refunds, audit |
| Domains | `domain.registered` / `domain.renewed` / `domain.expired` / `domain.suspended` / `domain.reactivated` / `domain.released` | domains / gateway (webhook re-emitted) | domains mirror update (`applyMirrorStatus` — no re-echo), audit |
| Domains | `domain.contact.rebound` / `domain.ns.changed` / `domain.transfer.completed` | domains | gateway calls, dns convergence trigger, audit |
| DNS | `dns.records.applied` / `dns.records.converged` / `dns.records.failed` / `dns.zone.status.changed` | dns / gateway | dns_zones mirror, user notification logging |
| Gateway | `gateway.webhook.received` (internal) | gateway | dispatch by event type to the mappings above |
| Abuse | `abuse.reported` / `abuse.updated` | domains / gateway | audit, admin notification logging |

> Mapping to registry outbound webhooks: webhook events (`domain.registered` etc.) are signature-verified and persisted by the gateway module, then re-emitted as same-domain events — **a webhook is one source of events, not a separate channel**.

## 5. Database helper (unified DB management surface)

- Drizzle + D1; the schema single source aggregates centrally; drizzle-kit migrations (hand-written migrations must run generate for the snapshot in the same batch).
- `core/db.ts` provides:
  - `getDb(env)`: D1 + drizzle instance (passed through request scope; no global singleton pollution);
  - `withTransaction(fn)`: transaction helper (D1 batch semantics wrapped; nested calls flatten into one transaction scope);
  - `paginate(cursor)`: cursor pagination helper (no offset on large tables);
  - audit-column auto-fill (created_at / updated_at).
- Repository base class: superseded by the **repo-merged-into-service** decision — `modules/*/service.ts` is the only SQL landing point (guard test: route files contain no `db.` builder calls; ledger/audit each have exactly one insert site). Cursor pagination lives in `core/db.ts` (`encodeCursor`/`decodeCursor`, `(created_at,id)` tuple keyset).
- The 13-table schema, state machines and lifecycles: `docs/PLAN.md` §4.

## 6. Queues and scheduling (Jobs / Cron)

- `core/queue.ts`: D1 persistent queue table (payload jsonb + status + retry count + visible-at), driver interface defaults to `D1Queue`, re-bindable to Cloudflare Queues.
- Cron Triggers entries (`src/jobs/`): expiry-reminder sweep, release sweep, **authoritative reconciliation** (full `domain.list` comparison against the mirror; repairs webhook-loss drift), queue retries, stale-order reclaim, webhook ledger cleanup.
- Job discipline: idempotent, bounded per batch (paged loops until drained, ≤200 per batch), capped retries, inspectable dead letters (admin surface).

## 7. Caching (KV)

- `core/cache.ts`: key convention `<module>:<entity>:<key>:<version>` (versioned keys prevent stale-cache residue), explicit TTL, a `getOrSet` helper.
- WHOIS lookup cache, TLD catalog cache (`suffix.catalog` sync), rate-limit counters (low-precision cases) live in KV; ledger/billing paths are never cached or bypassed.

## 8. Security design

- Auth: OAuth (GitHub / Google / Cloudflare) + sessions (HttpOnly Cookie + D1 session table + revocation); Turnstile per route group (register / login / sensitive operations).
- Registration: invite-code hard gate + per-TLD holding caps (portal-side policy table).
- Gateway: bidirectional HMAC-SHA256(`${ts}.${body}`) verification fail-closed (no key configured = channel closed), ±5 min time window, 64 KB cap, idempotency ledger, signature verification before rate limiting (inbound webhooks).
- Input: everything through zod; error messages leak no internals; admin operations require reason + audit.
- Details: `docs/PLAN.md` §6.

## 9. Setup Wizard (admin onboarding wizard)

First-deployment guided configuration: brand name / contact email / abuse email / help-forum URL / Telegram channel / gateway URL+key / Turnstile keys / OAuth callbacks. Written into the `settings` single source (typed reads); the portal stays in maintenance mode until the wizard completes.

## 10. Extension guide (third-party developers / AI assistants, quick start)

1. Read `AGENTS.md` (rules) → this file (layering and events) → pick one module's source and compare it against "Module anatomy" in AGENTS.md.
2. Adding a capability = adding files inside a module (schema/action/repo/route); the framework layer stays untouched.
3. Cross-module reactions go through events; swapping external dependencies goes through container re-binding; registry integration goes through the gateway module.
4. Pre-commit self-check: guard tests green, events/error codes/schemas documented in the same batch, no direct writes bypassing Kernel/envelope/repository.
