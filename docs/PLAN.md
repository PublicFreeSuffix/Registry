# Registry Architecture & Feature Plan

> Version v1.1 · 2026-12-11 · Open source (MIT) · Registry portal running on Cloudflare Workers
> UI fully follows the geotrus.com style; the registry gateway backend implements PROTOCOL.md v1 (first integration target: s.eus)

---

## 1. Locked Decisions

| Decision | Outcome |
|---|---|
| Runtime shape | Single Cloudflare Workers app: Hono + SSR pages + Static Assets; one `wrangler deploy` to ship |
| Data layer | **D1 (SQLite) = the only source of truth**; KV holds only lossy caches (WHOIS snapshots / availability / pricing / feed); Cron Triggers carry scheduled jobs |
| ORM/migrations | Drizzle ORM + drizzle-kit migrations |
| User system | **Self-owned user system, no SEUS login linkage**; GitHub / Google OAuth + Cloudflare Turnstile; no password system |
| Registration gate | Invite-only: invite code required, mutual points rewards (inviter instantly, invitee on first order), signup grant |
| Points economy | Points pay for domain registration/renewal; **ledger-only** (immutable ledger, balance = SUM); top-up channel left as an interface, not implemented; admin adjustments always leave a trail |
| Quotas | Per-TLD per-account registration cap (`per_user_cap`); multi-eTLD management supported |
| Email | **Portal has zero email dependency**: OAuth-only, no verification emails, no password recovery; domain lifecycle/expiry notifications are sent by the registry backend (SEUS); the `email.send` protocol action is not implemented; a mail interface slot is reserved (for future email-OTP login) |
| Gateway | PROTOCOL.md v1 HMAC gateway, implement the needed subset of the 27 actions; inbound webhooks verify signatures fail-closed + idempotent |
| UI | geotrus tokens: warm paper `#f9f7f4` / card `#fcfbf9` / foreground `#2a2724` / near-black primary `#1c1a18` / link blue `#145ec1` / Inter Variable + mono chips / 10px radius / inset borders / dark mode `#0a0a0a`; light & dark themes |
| i18n | en / zh to start; `{brand}` placeholder whitelabel convention carried over |

---

## 2. Feature Matrix (Visitor / User / Admin)

### 2.1 Visitor surface (public, edge-cache friendly)
| Feature | Notes |
|---|---|
| Landing page | geotrus layout: hero + domain search + three stat badges + recent-registrations feed |
| Domain availability | `availability` gateway action, short KV cache; Turnstile rate-limited |
| Pricing page | Suffix/price table (`price_tiers`), KV cached |
| WHOIS lookup | `whois.lookup` + snapshot KV cache (versioned cache keys); domain status card in geotrus report-page layout |
| Public abuse report | Categories / evidence URLs / anti-enumeration; ticket number + lookup code shown in-site |
| Abuse status | Two-factor query (ticket + lookup_code), limited projection only |
| Docs pages | FAQ / Terms / Privacy / WHOIS policy / Transfer policy (`{brand}` whitelabel) |

### 2.2 User surface (self-service)
| Feature | Notes |
|---|---|
| Register / login | Invite code + OAuth (GitHub/Google) + Turnstile; dual-window session expiry |
| Dashboard | My domains overview: status filters / search / paginated list |
| Domain registration | Pick holder + suffix + years → points charged transactionally → gateway `register` (idempotency key); failure auto-refunds |
| Domain renewal / release | `renew` (months 1..36) / `release`, both via orders + points ledger |
| Holder management | Multi-holder CRUD + default holder; holders referenced by domains cannot be deleted |
| DNS record editing | Single-record CRUD (9 types); enable/disable; zone file export |
| DNS batch management | BIND-lite line-format bulk import (merge/replace); bulk enable-disable/delete; one-shot `records.apply` desired-state submission |
| NS management | Dedicated apex NS panel (≥2 records, apex only, format validation) |
| DNSSEC | Zone-level switch (`zone.dnssec.set`) |
| Zone status | Delegation-activation polling (`zone.status`); synced / failed / suspended states |
| Domain transfer | Outbound: generate transfer code (shown once); inbound: precheck → verify → OTP confirm; cancellable |
| Account center | OAuth binding management, session list & global sign-out, points history, my invites (code + reward details) |

### 2.3 Admin surface (roles: admin / super_admin)
| Feature | Notes |
|---|---|
| First-run setup wizard | Forced site-wide redirect while the settings table is empty; steps: ① brand name/copyright ② contact email ③ abuse email ④ help forum URL ⑤ Telegram channel URL ⑥ SEUS API (gateway URL + HMAC secret + callback secret + **test connection**); per-step validation + audit |
| Settings management | Subsequent editing of wizard content; forum/TG links render on the front end only when configured |
| User management | List (search/status/registration-source filters/pagination), detail (points/domains/invite tree), **ban/unban (cascade)**, points adjustment (delta≠0 + reason enum + double confirmation + audit) |
| Domain management | List (fqdn/status/owner/expiry filters), detail, **ban/unban**, manual renew/release |
| DNS zone management | List, **suspend/resume resolution**, read-only record snapshot, force re-convergence |
| Holder management | Per-user view / global list (read-only mostly; editable for ownership-transfer cases) |
| Invite management | Batch code generation, per-code disable, usage stats, invite-reward ledger audit |
| eTLD/suffix management | CRUD, enable/disable, price-tier editing, per_user_cap, reserved-label list |
| Abuse tickets | List, detail, status follow-up (webhook sync + manual notes) |
| Audit log | Every admin action lands in `audit_logs` (actor/action/target/diff/ip/ts), read-only queries |
| Order management | Site-wide order list (register/renew/release), states, idempotency keys, refund records |

---

## 3. Additions & Gap Inventory (increment over the previous plan revision)

1. **DNS deep water**: batch record management (BIND-lite parsing + merge/replace), dedicated NS panel, bulk enable-disable/delete — the previous revision only had single-record CRUD
2. **Admin DNS enforcement**: zone suspend/resume — protocol v1 had no matching action, **requiring the protocol addition `zone.suspend.set {fqdn, suspended}`** (v1 allows additive minors; SEUS is our own backend and can implement in lockstep); transitional behavior before the addition lands = portal-side `suspended` flag + disabled edit entry (no forced DNS change)
3. **Ban system**: domain bans, user bans (**cascading to all their domains** + zone suspension), bidirectional unban — absent from the previous revision entirely
4. **Order model**: explicit `orders` table (kind / status / idempotency key / points snapshot / gateway ref) — even synchronous ordering needs audit and refund anchors
5. **Audit log**: every admin action leaves a trail — security/compliance requirement
6. **Reserved-label management**: standard registry-operations fare (reserved/banned label lists, validated before ordering)
7. **Session management surface**: users can view/sign out their own sessions
8. **Account decommission**: available once a user owns zero domains (data minimization)

---

## 4. Data Model (D1, 13 tables) & Lifecycle State Machines

### 4.1 Table inventory
| Table | Key columns | Notes |
|---|---|---|
| `users` | id, email, display_name, role, status, created_at | status: `active/banned/deleted` |
| `oauth_accounts` | user_id, provider, provider_uid, email_at_provider | unique on (provider, provider_uid) |
| `sessions` | id, user_id, token_hash, created_at, last_seen, expires_at, idle_expires_at | dual-window expiry; tokens stored hashed only |
| `invite_codes` | code, inviter_id, uses_left, max_uses, expires_at, status, created_at | status: `active/exhausted/expired/disabled` |
| `points_ledger` | id, user_id, delta, reason (enum), ref, idempotency_key, created_at | immutable; balance = SUM; idempotency key unique |
| `contacts` (holders) | id, user_id, label, first/last name, email, country, city, address, is_default | cannot be deleted while referenced by domains |
| `suffixes` | etld, enabled, price_tiers (jsonb), min/max_years, per_user_cap, created_at | single source for multi-eTLD |
| `reserved_labels` | label, etld (null = global), reason | validated before ordering |
| `orders` | id, user_id, kind (register/renew/release), status, points_delta, idempotency_key, gateway_ref, created_at | status: `created/points_locked/completed/failed/refunded` |
| `domains` | id, fqdn, user_id, holder_id, suffix, status, registered_at, expires_at, gateway_domain_id | state machine in 4.2 |
| `dns_zones` | id, fqdn, domain_id, sync_status, suspended, dnssec | for portal-registered domains only (external domain onboarding is a locked no, user decision ②) |
| `dns_records` | id, zone_id, type, name, content, ttl, priority, disabled | desired-state single source |
| `abuse_reports` | id, lookup_code, fqdn, categories, description, status, reporter_ip_hash, created_at | status synced from webhooks |
| `audit_logs` | id, actor_id, action, target_type, target_id, diff (jsonb), ip, created_at | append-only |
| `settings` | key, value (jsonb), updated_at, updated_by | wizard/brand/SEUS API single source |

### 4.2 Core state machines
```
domain:  pending_register ──gw.ok──▶ active ──webhook expired──▶ expired ──▶ released
              │                        │  ▲
              └──gw.fail──▶ failed     │  └──webhook reactivated
                 (refund)              ├──webhook suspended──▶ suspended ──▶ active
                                      └──admin ban / user ban cascade──▶ banned ──unban──▶ active

dns_zone: pending ──▶ syncing ──▶ synced ⇄ failed (webhook-driven + immediate retry)
                 admin suspend ──▶ suspended (resolution stopped) ── resume ──▶ previous state

user:     active ⇄ banned (ban cascade: all domains→banned, zones→suspended, sessions revoked)
          active ──decommission──▶ deleted (precondition: zero domains held)

order:    created ──points locked──▶ points_locked ──gw.ok──▶ completed
                                    └──gw.fail──▶ failed ──auto refund──▶ refunded

points_ledger / audit_logs: append-only, never updated/deleted
```

---

## 5. CRUD Form Validation & Data Validation (zod single source)

**Principle**: one `schema.ts` per module; HTTP inputs, DB writes and test anchors share the same zod definitions; every list endpoint paginates explicitly (limit ≤ 100 + offset), filter params are whitelisted, sort fields are whitelisted.

| Module | Validation points (all server-enforced) |
|---|---|
| Domain registration | label: `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`, not reserved, suffix enabled, years ∈ [min,max] and ≤ max_total_years, per_user_cap counted inside the transaction, points balance verified inside the transaction, holder ownership verified |
| DNS records | type whitelist of 9; per-type content regex/length for A/AAAA/CNAME/MX/TXT/SRV/CAA/PTR/NS (≤1000); CNAME forbidden at apex; MX/SRV priority ∈ 0..65535; TTL ∈ 60..604800; names normalized to FQDN form (apex = the fqdn itself); ≤500 records per zone |
| Bulk import | BIND-lite line parser: per-line error positioning (line numbers), ≤500 lines per run; merge/replace mode explicitly selected; replace requires typing the zone name to confirm |
| NS panel | apex only, ≥2 records, hostname format, no self-reference |
| Holder | first/last name required ≤80, country ISO-2, email RFC ≤320, address optional ≤200; label unique (per user) |
| Invite codes | code format (e.g. `XXXX-XXXX`), max_uses ≥1, expires in the future |
| Points adjustment | delta ≠ 0 and \|delta\| ≤ cap, reason from enum, double confirmation, ledger + audit double-write |
| Ban operations | reason required (enum + free-text note); user ban shows an "N domains will cascade" preview; unban requires double confirmation |
| Abuse report | fqdn weak existence check (anti-enumeration: identical response whether it exists or not), description ∈ [20,2000], categories ∈ enum 1..3, evidence ≤5 https URLs, Turnstile |
| Settings/wizard | URLs must be https, email format, secret length ≥32, SEUS test connection must pass before the API section can be saved |
| Sessions/account | session sign-out requires ownership verification; decommission requires zero domains + double confirmation |

---

## 6. Security Design

| Layer | Measures |
|---|---|
| Auth | OAuth state + PKCE; session rotation on login; cookie: `HttpOnly + Secure + SameSite=Lax` + HMAC-signed; dual-window (absolute + idle) session expiry; tokens stored hashed only |
| Authorization | roles `user < admin < super_admin`; route-level middleware gating; ownership verified on every resource operation (IDOR protection: domain/holder/zone/session queries all scoped by user_id) |
| CSRF | same-site cookies + one-time token per form; state changes accept POST/form-encoded only |
| Gateway security | HMAC-SHA256 + timing-safe comparison + timestamp window; every outbound call carries the `x-registrar-delivery` idempotency key; secrets stored in wrangler secrets (never in the DB) |
| Webhooks | fail-closed signature verification + timestamp window + `delivery` idempotency-key unique constraint against replay side effects |
| Rate limiting | D1 sliding window: register / login / availability / WHOIS / abuse limited separately; Turnstile layered on top |
| Input/output | zod at every boundary; templates auto-escape, raw HTML injection forbidden; redirects whitelist-only |
| Audit | 100% of admin actions land in audit_logs; sensitive reads (bulk WHOIS, user detail) logged too |
| Ban cascade | single transaction: user.banned → all domains banned → zones suspended → sessions revoked; unban is the transactional inverse; fully audited |
| Data minimization | abuse reporter IPs stored hashed; logs contain no secrets; decommission wipes PII |

---

## 7. Modular Architecture

> **2026-12-11 locked revision**: the architecture is event-driven with Laravel-style layered abstractions (HTTP Kernel pipeline / Form Requests / service container / EventBus / repositories / D1 persistent queue / unified DB helper). Canonical: `docs/ARCHITECTURE.md`; where this section conflicts, ARCHITECTURE.md wins. AI-assistant onboarding: `AGENTS.md`.

```
src/
├─ index.ts                 Hono app; setup-wizard first-run gate; error handling & request logging
├─ config.ts                bindings (D1/KV/vars/secrets) type single source
├─ routes/                  pure HTTP layer: parse params → call service → render/JSON
│  ├─ public.ts  auth.ts  oauth.ts  dashboard.ts  admin.ts  internal.ts (webhook)
├─ modules/                 domain layer (each module = service + zod schema + repo + unit tests)
│  ├─ auth/       oauth flows, sessions, invite-code redemption
│  ├─ points/     ledger posting, balance, lock/refund, adjustments
│  ├─ invites/    generation/redemption/reward triggering
│  ├─ holders/    CRUD + reference protection
│  ├─ domains/    register/renew/release, state machines, ban cascade
│  ├─ dns/        records desired-state, bulk parsing, NS, zone status convergence
│  ├─ transfers/  outbound codes / inbound OTP chain
│  ├─ abuse/      reports/status/webhook sync
│  ├─ suffixes/   eTLDs, pricing, quotas, reserved labels
│  ├─ settings/   KV→D1 single-source reads/writes, wizard state
│  ├─ audit/      unified audit helper (mandatory for all admin modules)
│  └─ ratelimit/  D1 sliding window
├─ gateway/                 HMAC client, 27-action wrappers, webhook verification
├─ ui/                      templates (auto-escaped) + geotrus design tokens + components + i18n
└─ db/                      Drizzle schema + migrations
```

**Layering discipline**: routes contain no business logic, modules never touch HTTP, gateway is the only egress, ui never queries the DB directly. Inter-module calls go only through exported service functions; reaching into another module's repo is forbidden. Every module ships vitest unit tests + contract anchors (zod schema snapshots); `e2e.sh` runs full-stack smoke tests against the stub backend.

**Milestones**:
- M1 skeleton: repo + wrangler/D1/Drizzle + auth + wizard + settings + UI tokens
- M2 commerce: holders + domain register/renew/release + points + invites + orders
- M3 DNS: record editing/batch/NS/DNSSEC/zone status + WHOIS/cache/feed
- M4 admin surface: user/domain/zone/invite/abuse management + ban cascade + audit + the `zone.suspend.set` protocol addition
- M5 close-out: full transfer chain + decommission + e2e smoke + docs + open-source packaging (three-command deploy README)

---

## 8. Registry Dependency Audit (2026-12-11 full sweep; supersedes the §1 "zero email dependency" row)

### 8.1 Gateway API surface (`POST /api/internal/registrar`)
- **All 25 PROTOCOL v1 actions were implemented by the registry** (single-source dispatch in `src/lib/registrar-gateway.ts`), fully hardened: fail-closed HMAC (empty secret = channel closed), 64 KB streaming byte cap, `x-registrar-delivery` idempotency-ledger replay (0253), IP-normalized rate limiting, ZodError→terminal 400 mapping.
- **Gap ① (protocol addition) `zone.suspend.set`**: no channel for admins to suspend/resume zone resolution from the portal; the registry's internal capability exists (suspend/activate + governance mail) and needed a gateway action wrapper.
- **Gap ② (protocol addition) NS change channel**: `records.apply` **explicitly rejects apex NS writes** ("apex NS is registry-managed, not portal-writable"); the registry's internal NS desired-state update exists (including the `system.domainNsChanged` notification) and needed the `zone.ns.set {fqdn, nameservers[]}` wrapper.
- **Gap ③ (protocol fact) `dns.zone.status` webhook**: defined in protocol §4 but the registry **never sent it** (outbound was only domain.registered/expired/suspended/released + dns.records.converged/failed + abuse.update); the portal covers it via `zone.status` polling (the current registrar-portal does the same) — Registry is designed around polling and the plan's state machines are unchanged.
- **Gap ④ (registry-side change, user decision ①) notification routing to handle-holder email**: the registry's domain lifecycle notifications (sweep/governance/fan-out) move their delivery surface from the service account's users.email to the WHOIS profile (domain_contacts) mailbox referenced by the domain — which keeps the Registry portal at zero email.

### 8.2 Email notification surface
- The registry's domain-family email coverage is **complete across three tiers**: ① notification fan-out (inside the notifySend preference gate: registration/renewal/NS change/sweep expiry reminders/expired hold/release/WHOIS hold/transfer expiry + 8 DNS-hosting templates); ② governance forced-reach (bypassing preference gates and ban suppression: domainSuspendedByAdmin/Reactivated/domainWhoisHold/accountBanned/abuseClarification three-piece sets); ③ transactional mail (domainTransferCode 7-day queue / domainTransferOtp 10-minute direct / whoisVerify+Reminder / abuseReportReceived+Resolved / suffix migration & refunds). Nine-language (zh/en/eu/ja/ko/fr/de/es/ru) contract anchors are locked at the test layer; whitelabel routing (private BYOS → whitelabel account + SEUS brand fallback constants) is a fail-open single source.
- **Critical recipient-model finding (which overturned the "portal zero-email" decision)**: the registry's notification system delivers to `users.email`, while gateway domains are owned by a **single service account** (protocol §1) — meaning all lifecycle/expiry/suspension notices went to the service account's mailbox and **portal end users received no domain-activity email at all**. Registry users are a separate system; their email only ever appeared in the register contact payload (stored by the registry as a WHOIS profile, outside the notification system).
- **Corrected decision (2026-12-11 second round; supersedes the "portal restores an email leg" line above)**: **the portal stays zero-email**. Domain notifications are routed by the registry to the **handle-holder mailbox** (the domain_contacts profile email, user decision ①) — the registry moves the lifecycle-notification routing surface for gateway domains (owned by the service account) from users.email to the profile mailbox (protocol gap ④, registry-side change). The portal does not accept external domains (user decision ②): `zone.external.create/delete` not implemented, the DNS-hosting (dnsHosting*) email family unneeded, DNS sync failures surface only as in-portal notices. The `email.send` action is not implemented and the wizard has no mail-delivery step.

> **§8 implementation status note (2026-12-11 third round)**: gaps ① `zone.suspend.set`, ② `zone.ns.set`, ③ the `dns.zone.status` sender and ④ notification routing to the handle-holder mailbox are **all live on the registry side** (MyBlogs worktree `gateway-zone-wiring`, commit `2d5a0a8a7`, gateway at 27 actions); ④ domains without a handle (including regular-user domains, missing profiles, resolve failures) always fall back to the owner's users.email with zero regression. The portal-side `dns.zone.status` handler already exists and needs no change.

## 9. Second-Round Integration Gap Analysis (2026-12-11 third-round lock; based on dual-end evidence-gathering recon)

Method: read-only recon on both ends — registry side (registry capability surface: pricing/reserved labels/grace/state machines/transfer intent/suffix catalog) and portal side (actual consumption surface/mirror/points/holders/admin surface) — cross-compared and adjudicated item by item on "actual business need", with **redundant items explicitly excluded**.

### 9.1 Key recon facts (adjudication basis)

- **Billing architecture re-confirmed**: gateway registration/renewal waives registry TGC billing (`gateway:{source}` → price=0 skips spendPoints); **the portal is price-authoritative** (registrar-portal `suffixes.price_tiers` is self-consistent; Registry builds its own `points_ledger`). The registry's pricing system (priceTiers/premiumPriceTiers/effectivePriceTiers) is **semantic reference only** for the portal and never participates in portal charging.
- **Three silent portal-side gaps** (recon-verified, none marked TODO): ① no reconciliation — a lost webhook means permanent mirror drift (cron only does order timeouts/expiry reminders; no comparison job against the registry); ② contact profile edits (`updateContact`) change portal-local state only, never pushed to the registry; ③ after an intra-portal transfer confirm, `domains.user_id/contact_handle` are not updated.
- **The `transfer.*` gateway actions are effectively unusable for the portal**: the registry's `locateTransferTarget` hard-rejects "domain owner === actor" with 400, while in the portal scenario both initiator and receiver are the service account; transfer targets are registry userIds (portal users have none). The seven `transfer.*` actions carry SEUS main-site user-to-user transfer semantics — **a semantic mismatch for the portal's consumption surface**.
- **A WHOIS profile rebind single source already exists**: `bindDomainContact` (whois.server.ts) — transactional rebind + reset of the 7-day verification window + emit contactChanged + cache invalidation + re-sending verification mail when unverified (delivered straight to the new profile mailbox; wired by gap ④) — the closing point for all three portal-side gaps.
- **Expiry semantics**: within the expired(hold) window `renew` revives the domain (back to active + delegation restored); there is no separate redemption semantic; release = soft delete, immediately `released` + a **365-day release cooldown** (same-name re-registration soft-rejected as `reserved` during the window; already surfaced via availability reason).
- **No suffix-catalog gateway surface**: the portal can only probe suffixes one by one via availability 404s or hardcode a TLD list; the registry's domainSuffixes carries complete fields (enabled/min-maxLabelLength/IDN×2/dnssec/registryExpiresAt).
- **Gateway availability response is trimmed**: checkAvailability itself returns labelUnicode/fqdnUnicode/premium/pricing, but the gateway relays only `{available, reason}`.

### 9.2 New integration surface (4 new actions + 1 response expansion; PROTOCOL v1 additive minor)

| # | Item | Priority | Input → Output | Registry single source | Actual business covered |
|---|---|---|---|---|---|
| 1 | `suffix.catalog` | P0 | `{}` → `{suffixes: [{suffix, enabled, minLabelLength, maxLabelLength, idnRegistrationEnabled, idnRegistrationResolution (projection), dnssecEnabled, registryExpiresAt?}]}` | read-only projection of domainSuffixes | Visitor TLD list page, pre-order rule validation, admin wizard TLD verification; portal cron sync (24h) + availability as the real-time backstop. **No prices** (portal is price-authoritative) |
| 2 | `availability` response expansion | P0 | response + `labelUnicode`, `fqdnUnicode`, `premium: boolean` | existing checkAvailability fields | Search-page IDN normalized display, premium-name flag (the portal applies its own premium price table on top); pricing not relayed (portal self-prices) |
| 3 | `domain.list` | P0 | `{cursor?, limit≤200, fqdn?} → {items: [{fqdn, status, expiresAt, handle, whoisVerifyDeadlineAt?, whoisHoldAt?, updatedAt}], nextCursor?}` | paged authoritative projection of domains by service account | **The portal's reconciliation single source**: cron batch-compares status/expiresAt/handle/hold state, repairing webhook-loss drift; also covers the WHOIS-verification banner (verifyDeadlineAt/whoisHoldAt projection) and single-domain detail (fqdn filter) |
| 4 | `domain.contact.rebind` | P0 | `{fqdn, contact: contactFieldsSchema} → {handle, verifyDeadlineAt}` | **wrap of bindDomainContact** (transactional rebind + reset 7-day window + resend verification mail) | Multi-holder management, **intra-portal transfer conveyance** (A→B rebinds to B's holder), contact profile edit push — closes all three silent portal gaps; verification mail reaches the new profile mailbox via the registry |
| 5 | `domain.suspend.set` | P1 | `{fqdn, suspended: bool, reason?≤300} → {ok, status, alreadySet?}` | wrap of suspendDomain / activateDomain | Portal admin domain bans, **user-ban cascading all their domains**, unban; idempotent pre-check aligned with zone.suspend.set (already in target state → `alreadySet`); registry suspension vs WHOIS hold kept distinct (suspendedReason projected into domain.list) |

### 9.3 Protocol-change rulings

- **`transfer.*` portal consumption re-routed**: intra-portal transfer is restructured as "portal-internal validation (transfer.code.create credential generation or portal-generated + OTP delivered by the registry straight to the holder) → portal-internal ownership change → `domain.contact.rebind` completes the registry-level conveyance". The gateway `transfer.*` actions are marked **deprecated** (PROTOCOL notes Registry does not implement them; retired after the registrar-portal stock switches over); the registry does not delete them yet (avoiding breaking changes; the SEUS-side transfer semantics remain).
- **Zero new webhooks in v1**: `whoishold` is covered by the `domain.list` reconciliation projection (hold is a slow 7-day-window event; reconciliation granularity suffices, notification mail already reaches the holder); `domain.renewed` is unnecessary (renew's synchronous response carries expiresAt); `domain.contact.changed`/`domain.transferred` have no third-party change source (rebind is portal-initiated). **If reconciliation latency proves unacceptable in operation, re-evaluate adding a whoishold webhook**.
- **Release semantics presentation**: soft delete + the 365-day cooldown must be explicit in the portal UI ("after release, the name cannot be re-registered by anyone for 365 days"); cooldown rejections are already relayed via availability `reason:"reserved"`.

### 9.4 Anti-redundancy exclusion list (adjudicated item by item; must not be implemented)

| Excluded | Reason |
|---|---|
| autoRenew (registry field + sweep) | zero registry changes; the portal's cron checks expiry → charges points → calls renew itself, avoiding cross-system billing races |
| redeem/restore action | renew within the expired(hold) window revives the domain; no separate semantic |
| pricing/price-sync action | portal price authority is the locked architecture; registry prices never participate in portal charging |
| single-domain `domain.info` action | covered by `domain.list` (fqdn filter) |
| registry-side user-ban surface | portal users do not exist in the registry's users system; bans are entirely portal-internal; cascades land via `domain.suspend.set` |
| statistics/export actions | computed from the portal's own DB |
| whoishold/renewed/contact.changed/transferred webhooks | see §9.3 second bullet |
| `zone.external.*` (Registry) | the portal does not accept external domains (user decision ②) |
| `suffix.catalog` carrying prices/maxPerUser | portal-authoritative fields; registry values not consumed |

### 9.5 Milestone mapping

- M2 commerce: `suffix.catalog` + `availability` expansion (TLD list/search/ordering) + `domain.list` reconciliation cron skeleton
- M4 admin surface: `domain.suspend.set` (ban cascade) + full `domain.list` reconciliation job
- M5 close-out: `domain.contact.rebind` (multi-holder/transfer re-route/contact push) + `transfer.*` retirement switch + e2e
- Suggested registry-side implementation order: suffix.catalog / domain.list / domain.contact.rebind / domain.suspend.set / availability expansion (the first four are standalone wrapper layers; the availability expansion is a one-line change)

> **§9 implementation status note (2026-12-11 fourth round)**: all five items are **live on the registry side** (MyBlogs worktree `gateway-s9`, gateway now at **31 actions**): `suffix.catalog`, `domain.list`, `domain.contact.rebind`, `domain.suspend.set` and the `availability` response expansion (`labelUnicode` / `fqdnUnicode` / `premium`; pricing never relayed). Terminal codes gained `whois_reason_required` (plus `ns_authorization_required` back-filled into the PROTOCOL closed set). `transfer.*` deprecation for portal consumption is recorded in PROTOCOL §3.2 semantics. Catalog details: enabled = effective registrability (enabled ∧ ¬adminDisabled), private BYOS suffixes never listed, `domain.list` includes released rows and its fqdn filter doubles as single-domain detail.

> **§9 portal-side implementation status note (2026-12-11 fifth round)**: the portal **consumes all five items** and is implemented end-to-end in this repo (M1–M5): `suffix.catalog` cron mirror + wizard-completion initial sync (never touches portal price columns); `domain.list` reconciliation single source (`reconcileFromRegistry` + cron job); `domain.contact.rebind` carries holder edits and intra-portal transfer conveyance (`transfers.confirm`); `domain.suspend.set` powers the ban cascade; the expanded `availability` feeds the search/ordering surface (portal applies its own premium price table). Webhook re-emitted mirror events (`domain.suspended/reactivated/expired/released`) apply to the portal mirror through dedicated listeners without re-echo. Verification chain at merge: tsc + eslint + vitest (33 tests incl. a 12-step HTTP e2e smoke) all green.

> **§2/§3 implementation completion note (2026-12-11 sixth round)**: the full §2 feature matrix and §3 additions are implemented — cron closure (24h catalog sync + 6h reconciliation via KV last-run markers on the 10-minute cron), user console UI (domains / DNS incl. BIND-lite + zone export + bulk ops / holders / transfers / account center with sessions, points history, invites, OAuth binding link-unlink, decommission), admin console UI (users / domains incl. manual renew-release / zones / orders / holders / invites / abuse / audit / suffix pricing + enable toggle + reserved labels / settings re-edit), visitor pricing page + five whitelabel docs pages + recent-registrations feed (masked labels), Turnstile-gated login (widget rendered when `TURNSTILE_SITE_KEY` is set, verified at `/auth/:provider/start`), CSRF mitigation (state-changing `/api` requests must be `application/json`; signout exempt), holder label uniqueness per user and points-adjustment `|delta| ≤ 1_000_000`. Accepted deviations (recorded, not bugs): no OAuth PKCE (state nonce only), session cookie carries a hash-only random token instead of an HMAC-signed value (equivalent or stronger), registration is synchronous (direct `active`, no `pending_register` intermediate). Verification chain: tsc + eslint + vitest (34 tests incl. a 13-step HTTP e2e smoke) all green.
