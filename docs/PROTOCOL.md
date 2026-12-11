# Registrar Portal ↔ Registry Backend Protocol (v1)

This document specifies the integration contract between a **registrar portal**
(this repository) and a **registry backend** (the system that actually owns
domain registrations, DNS zones, WHOIS/RDAP and abuse handling).

It exists so that:

1. contributors can develop and test the portal **without a real backend**
   (`test/stub-main.mjs` is a reference stub implementation), and
2. anyone can implement a **compatible backend** in any language.

> Scope boundary: this repository is only the customer-facing registration
> portal. The registry core (registration authority, abuse enforcement,
> DNS fleet, trust anchors) is **not** part of this project — it is whatever
> service implements the protocol below.

---

## 1. Topology

```
user ──> portal (this repo; own users, own Postgres, own job queue)
           │  outbound actions  ──HMAC──>  backend  POST /api/internal/registrar
           └─  inbound webhooks  <──HMAC──  backend  POST {portal}/internal/webhook
```

- The portal is the **source of truth** for its own users, orders, contacts
  (local handles) and DNS record *desired state*.
- The backend is the **source of truth** for registrations, delegation, DNS
  *converged state*, WHOIS/RDAP and abuse decisions.
- The backend executes every action as a **single service account**
  (recommended username: `registrar-portal`, e.g. email
  `registrar-portal@registrar.internal`). Portal end-users exist only on the
  portal side; the backend never sees per-portal-user identities.

## 2. Authentication (both directions)

HMAC-SHA256 over the raw request body, keyed with a shared secret
(≥ 32 random chars):

```
signature = HMAC_SHA256(secret, `${unixSeconds}.${rawBody}`)   // lowercase hex
header    = x-registrar-signature: t=<unixSeconds>,v1=<signature>
```

Verification rules (implementations MUST):

- header must match `^t=(\d+),v1=([0-9a-f]{64})$`;
- `|now - t| ≤ 300` seconds (replay window);
- comparison must be constant-time;
- **fail-closed**: empty/unset secret disables the whole channel
  (portal → backend calls fail; backend → portal callbacks are skipped).

Reference implementation (both directions): `src/gateway/client.ts`.
Outbound requests also carry `x-registrar-timestamp` and
`x-registrar-source: registrar-portal` (informational).

## 3. Outbound: portal → backend actions

`POST {backend}/api/internal/registrar`

- Body: `{"action": "<name>", "payload": {...}}`, JSON, ≤ **64 KB UTF-8 bytes**.
- Every action SHOULD be sent with the idempotency header
  `x-registrar-delivery: <stable key>` (see §5).
- Backends SHOULD rate-limit this endpoint per source IP.

### 3.1 Error envelope

Non-2xx responses use `{"error": "<code>", "terminal": <bool>}`:

- `terminal: true` → deterministic failure; the portal marks the job failed and
  **never retries**;
- `terminal: false` → transient; the portal retries with bounded backoff.

Payload validation failures (schema mismatch) MUST be reported as
`{"error":"bad_request","terminal":true}` with HTTP 400.

Closed set of terminal codes (v1):

```
domain_taken, domain_reserved, domain_invalid_label, domain_label_idn_disabled,
domain_prealloc_reserved, domain_suffix_disabled, domain_suffix_limit_reached,
domain_max_years, domain_limit_reached, domain_expired, domain_released,
whois_required, whois_contact_limit_reached, whois_contact_in_use,
byos_admin_disabled, byos_low_expiry_hold, byos_suffix_private,
byos_dnssec_unsupported, byos_agreement_required, ns_hosted_suffix,
bad_request, forbidden, not_found, whois_verify_invalid,
ns_authorization_required, whois_reason_required
```

Unknown codes are treated as retryable by the portal.

### 3.2 Action reference

| action | payload | response (200 `{ok:true, …}` shape) |
|---|---|---|
| `availability` | `{label ≤80, suffix ≤120}` | `{available: bool, reason: string\|null, labelUnicode, fqdnUnicode, premium: bool}` — IDN normalized display + premium flag (portal applies its own premium price tier on top; registry pricing is never relayed) |
| `register` | `{fqdn, years: 1..3, contact, portalOrderId?}` — `contact = {label?, firstName, lastName, email, country (ISO-2), province, city, address1?, address2?, phone?, fax?}` | `{domainId, handle, expiresAt (ISO\|null), zoneCreated}` |
| `renew` | `{fqdn, months: 1..36, portalOrderId?}` | `{expiresAt (ISO)}` |
| `release` | `{fqdn}` | `{ok: true}` |
| `records.apply` | `{fqdn, records[] ≤500}` — record = `{type: A\|AAAA\|CNAME\|MX\|TXT\|SRV\|CAA\|PTR\|NS, name (FQDN form; apex = the fqdn itself), content ≤1000, ttl: 60..604800, priority?}` | `{ok, zoneId, applied}` |
| `email.send` | `{to ≤320, subject ≤300, body ≤20000, fqdn?}` (plain text; `fqdn` lets backends route white-label mail) | `{ok}` |
| `whois.lookup` | `{q ≤260}` | WHOIS snapshot projection `{status: found\|nomatch\|unsupported, …}` |
| `vercel.projects` | `{}` | `{projects: […]}` |
| `vercel.deploy` | `{fqdn, projectId ≤200}` | deploy state |
| `vercel.status` | `{fqdn}` | deploy state |
| `vercel.unbind` | `{fqdn}` | `{ok}` |
| `vercel.link.start` | `{portalReturn (must be https)}` | `{url}` (backend bind-ticket URL) |
| `zone.external.create` | `{fqdn}` | `{zoneId, fqdn, status, hostingMode}` |
| `zone.external.delete` | `{fqdn}` | `{ok}` |
| `zone.status` | `{fqdn}` | `{status, …}` (portal polls for delegation activation) |
| `zone.suspend.set` | `{fqdn, suspended: bool, reason 1..300}` | `{ok, zoneId, fqdn, status, alreadySet}` — admin suspend/resume of the zone's DNS resolution; idempotent (already in target state → `{ok, alreadySet:true}`); `ns_authorization_required`-style policy rejections are terminal |
| `zone.ns.set` | `{fqdn, nameservers: 2..4 hostnames}` | `{ok, fqdn, nameservers, syncStatus}` — **the only NS write channel** (records.apply rejects apex NS); subject to the registry's NS authorization policy (`ns_authorization_required` when the suffix forbids external NS); delegation sync + zone apex-NS convergence happen server-side |
| `suffix.catalog` | `{}` | `{suffixes: [{suffix, enabled, minLabelLength, maxLabelLength, idnRegistrationEnabled, idnRegistrationResolution, dnssecEnabled, registryExpiresAt? (BYOS only)}]}` — read-only suffix catalog (portal cron sync + TLD list page + pre-order rule validation); **carries no prices** (the portal is price-authoritative); private BYOS suffixes are never listed |
| `domain.list` | `{cursor?, limit ≤200 (default 50), fqdn?}` | `{items: [{fqdn, status, expiresAt (ISO), handle, whoisVerifyDeadlineAt (ISO\|null), whoisHoldAt (ISO\|null), updatedAt (ISO)}], nextCursor?}` — paged authoritative projection of the service account's domains (released rows included); `fqdn` exact filter doubles as single-domain detail (no separate `domain.info`); **the portal's reconciliation single source** for repairing webhook-loss drift |
| `domain.contact.rebind` | `{fqdn, contact}` (contact = register's contact shape) | `{handle, verifyDeadlineAt (ISO\|null)}` — transactional WHOIS-holder rebind (resets the domain's 7-day verification window, emits contactChanged, re-sends the verification mail to the new profile mailbox); covers holder management, intra-portal transfer conveyance and contact-edit push — **portal-side transfers are conveyed through this action, not `transfer.*`** (which carries main-site user-to-user semantics and is deprecated for portal consumption) |
| `domain.suspend.set` | `{fqdn, suspended: bool, reason? ≤300}` | `{ok, fqdn, status, alreadySet?}` — admin suspend/resume of a domain (delegation withdrawal + sub-zone cascade + enforcement ledger + notice mail all preserved server-side); idempotent (already in target state → `alreadySet:true`; expired(hold) confirms `alreadySet` in both directions — revival is `renew` semantics); activating a WHOIS-held domain without `reason` → `whois_reason_required` (terminal) |
| `zone.dnssec.set` | `{fqdn, enabled: bool}` | `{ok}` |
| `transfer.code.create` | `{fqdn}` | `{transferCodeId, code (plaintext, returned once), expiresAt}` |
| `transfer.precheck` | `{fqdn}` | precheck result |
| `transfer.code.verify` | `{fqdn, code 8..64}` | verify result |
| `transfer.request` | `{fqdn, code 8..64}` | `{transferId, expiresAt}` |
| `transfer.confirm` | `{transferId 8..64, otp: /^\d{6}$/}` | `{fqdn, …}` |
| `transfer.overview` | `{fqdn}` | overview projection |
| `transfer.cancel` | `{fqdn}` | `{ok}` |
| `abuse.report` | `{fqdn, categories: 1..3 strings, description: 20..2000, evidenceUrls? ≤5 URLs, email ≤320, locale?, _portalTicketId? (uuid)}` | `{reportId, createdAt}` — **`reportId` MUST equal `_portalTicketId` when provided** (it is the portal's local ticket anchor; see §6) |
| `abuse.status` | `{reportId 8..64}` | `{id, fqdn, status, handlingNote, createdAt, resolvedAt}` (limited projection; no reporter PII) |

Semantics the backend MUST honour:

- `register`/`renew`/`release` operate on domains **owned by the service
  account**; requests for domains of other owners are `not_found`.
- `records.apply` is a **full replacement** of the zone's record set (desired
  state convergence). Apex `NS` records are registry-managed and MUST be
  rejected with `bad_request`; `zone.ns.set` is the only channel through which
  the portal may change a domain's delegation NS (registry-side authorization
  policy still applies).
- `email.send` is a delegation: the backend renders the raw text through its
  own mail channel (no portal branding is applied server-side).
- `abuse.report` is rate-limited and anti-enumeration on the portal side; the
  backend should keep the same property (non-existent and released domains
  must yield the same error).
- `transfer.*` actions carry main-site user-to-user transfer semantics and are
  **deprecated for portal consumption** (the registry hard-rejects transferring
  a domain to its owner, which is exactly the portal's shape): intra-portal
  transfers are portal-internal ownership changes conveyed to the registry via
  `domain.contact.rebind`. The actions stay implemented (no breaking change)
  but new portal integrations must not use them.

## 4. Inbound: backend → portal webhooks

`POST {portal}/internal/webhook`

- Same HMAC header and verification rules as §2 (verification happens **before**
  rate limiting).
- Body: `{"event": "<name>", "deliveryId": "<unique, [A-Za-z0-9._:-]{1,128}>", …}`.
- **Idempotency**: the portal stores `deliveryId` under a UNIQUE constraint and
  silently acks duplicates (`{"ok":true,"duplicate":true}`).
- Apply failures return `{"ok":false,"error":"apply_failed"}` with HTTP 400 —
  backends should treat 4xx callbacks as terminal (no retry) and 5xx/network
  errors as retryable with a small bounded budget.

### Event reference (v1)

| event | extra fields | portal effect |
|---|---|---|
| `domain.registered` | `fqdn`, `expiresAt?`, `data.domainId` | local domain row → `active` (pending/failed rows only) |
| `domain.expired` | `fqdn`, `expiresAt?`, `reason?` | local row → `expired`; expiry-reminder mail to owner |
| `domain.suspended` | `fqdn`, `reason?` | local row → `suspended`; zone marked suspended |
| `domain.released` | `fqdn`, `reason?` | local row → `released`; zone marked suspended |
| `dns.zone.status` | `fqdn`, `status`, `reason?` | zone status convergence (`active`/`suspended`) — emitted on admin suspend/resume, overdue auto-suspend and back-payment reactivation, and domain-level suspension/reactivation cascades |
| `dns.records.converged` | `fqdn`, `data.zoneId` | zone `sync_status → synced` |
| `dns.records.failed` | `fqdn`, `reason?`, `data.zoneId` | zone `sync_status → failed` + immediate re-sync schedule |
| `abuse.update` | `reportId` (= portal ticket id), `status`, `fqdn`, `reason?`, `data.resolvedAt` | local abuse ticket status update |

Unknown events are acknowledged without failure (forward compatibility:
"registered-and-ignored"), so backends may add events without breaking older
portals.

## 5. Delivery idempotency (outbound)

Network retries make **at-least-once** delivery the only safe assumption.
Every mutating action SHOULD carry a stable `x-registrar-delivery` key — the
portal uses `reg:<orderId>`, `rel:<domainId>`, `abuse:<ticketId>`,
`zone:<zoneId>:<timestamp>` style keys.

Backends SHOULD keep a delivery ledger: on duplicate key, **replay the stored
success response** instead of re-executing. Without this, a lost response after
a successful `register` makes the retry fail with `domain_taken` (terminal) and
the portal would mark a paid order as failed while the domain exists.

## 6. Abuse ticket anchoring

The portal creates its local abuse ticket first (own UUID) and sends it as
`_portalTicketId`. A compatible backend MUST use that UUID as the ticket
identifier so that the `abuse.update` webhook (which carries `reportId`)
matches the portal's row. Duplicate deliveries of `abuse.report` must be
idempotent (return the existing ticket).

## 7. Minimal backend checklist

To be protocol-compatible a backend must:

1. implement §2 HMAC verification (fail-closed);
2. implement the 31 actions of §3.2 it wants to support, with the documented
   error envelope (unknown action → `bad_request`, terminal);
3. honour §3.2 semantics (service-account ownership, full-replace records,
   apex-NS protection, abuse anchoring);
4. emit the §4 webhooks it can support (any subset; unknown-event tolerance
   makes partial support safe), with unique `deliveryId` per event;
5. (recommended) keep the §5 delivery ledger.

`test/stub-main.mjs` is a runnable minimal reference of this protocol for
local development and e2e (`bash test/e2e.sh`).

## 8. Versioning

- This document is **protocol v1**. Additive changes (new actions, new event
  types, new optional payload fields) are minor bumps; breaking changes
  (removing/renaming fields, changing terminal semantics) require a new
  protocol version and portal release.
- The portal tolerates: unknown events (ack), unknown error codes (retryable),
  extra JSON fields (ignored).
