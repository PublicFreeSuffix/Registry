/**
 * src/db/schema.ts — the single-source schema aggregate (docs/PLAN.md §4.1:
 * 13 business tables) plus two infrastructure tables (gateway_deliveries =
 * webhook idempotency ledger; jobs = D1 persistent queue). All timestamps are
 * unix epoch milliseconds (integer) — D1/SQLite friendly, cursor-paginatable.
 *
 * Conventions: `created_at/updated_at` audit columns on mutable rows;
 * append-only tables (points_ledger / audit_logs / gateway_deliveries) are
 * never updated; soft delete declared explicitly per table (domains.status =
 * released; users.status = deleted).
 */

import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

const now = () => Date.now();
const createdAt = integer("created_at").notNull().$defaultFn(now);
const updatedAt = integer("updated_at").notNull().$defaultFn(now);

/* ------------------------------- users & auth ------------------------------ */

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(), // nano-id string
    email: text("email").notNull(), // email at OAuth provider (no verification mail — zero-email decision)
    displayName: text("display_name").notNull(),
    role: text("role", { enum: ["user", "admin", "super_admin"] }).notNull().default("user"),
    status: text("status", { enum: ["active", "banned", "deleted"] }).notNull().default("active"),
    banReason: text("ban_reason"),
    signupSource: text("signup_source").notNull().default("invite"), // invite | seeded_admin
    createdAt,
    updatedAt,
  },
  (t) => [uniqueIndex("users_email_key").on(t.email), index("users_status_idx").on(t.status)],
);

export const oauthAccounts = sqliteTable(
  "oauth_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(), // github | google
    providerUid: text("provider_uid").notNull(),
    emailAtProvider: text("email_at_provider").notNull(),
    createdAt,
  },
  (t) => [uniqueIndex("oauth_provider_uid_key").on(t.provider, t.providerUid), index("oauth_user_idx").on(t.userId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(), // sha256 only — tokens never stored raw
    createdAt,
    lastSeen: integer("last_seen").notNull(),
    /** dual-window expiry (docs/PLAN.md §2.2): absolute + idle */
    expiresAt: integer("expires_at").notNull(),
    idleExpiresAt: integer("idle_expires_at").notNull(),
  },
  (t) => [uniqueIndex("sessions_token_key").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

export const inviteCodes = sqliteTable(
  "invite_codes",
  {
    id: text("id").primaryKey(),
    code: text("code").notNull(), // XXXX-XXXX format, validated in schemas
    inviterId: text("inviter_id"), // null = system grant
    usesLeft: integer("uses_left").notNull().default(1),
    maxUses: integer("max_uses").notNull().default(1),
    status: text("status", { enum: ["active", "exhausted", "expired", "disabled"] }).notNull().default("active"),
    expiresAt: integer("expires_at"),
    createdAt,
  },
  (t) => [uniqueIndex("invite_codes_code_key").on(t.code), index("invite_status_idx").on(t.status)],
);

/* --------------------------------- points --------------------------------- */

export const pointsLedger = sqliteTable(
  "points_ledger",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(), // immutable; balance = SUM(delta)
    reason: text("reason").notNull(), // signup_grant | invite_reward | order_charge | order_refund | admin_adjustment
    ref: text("ref"), // order id / invite id / domain fqdn
    idempotencyKey: text("idempotency_key"), // unique — replay-safe posting
    createdAt,
  },
  (t) => [
    uniqueIndex("points_ledger_idem_key").on(t.idempotencyKey),
    index("points_user_idx").on(t.userId, t.createdAt),
  ],
);

/* ------------------------------ holders (contacts) ------------------------- */

export const contacts = sqliteTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    label: text("label").notNull(), // unique per user
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email").notNull(),
    country: text("country").notNull(), // ISO-2
    city: text("city").notNull(),
    address1: text("address_1"),
    address2: text("address_2"),
    phone: text("phone"),
    fax: text("fax"),
    isDefault: integer("is_default", { mode: "boolean" }).notNull().default(false),
    createdAt,
    updatedAt,
  },
  (t) => [uniqueIndex("contacts_user_label_key").on(t.userId, t.label)],
);

/* ------------------------------ registry mirror ---------------------------- */

export const suffixes = sqliteTable(
  "suffixes",
  {
    id: text("id").primaryKey(),
    etld: text("etld").notNull(), // A-label suffix as registered via gateway
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
    minLabelLength: integer("min_label_length").notNull().default(2),
    maxLabelLength: integer("max_label_length").notNull().default(63),
    /** the portal is price-authoritative (docs/PLAN.md §9.1): tiers are our own points pricing */
    priceTiers: text("price_tiers").notNull().default("[]"), // JSON [{years,price}]
    premiumPriceTiers: text("premium_price_tiers").notNull().default("[]"), // JSON [{maxLen,price}]
    minYears: integer("min_years").notNull().default(1),
    maxYears: integer("max_years").notNull().default(3),
    perUserCap: integer("per_user_cap"), // null = global default
    /** gateway projection mirror (suffix.catalog): idn / dnssec / registry expiry */
    idnRegistrationEnabled: integer("idn_registration_enabled", { mode: "boolean" }).notNull().default(true),
    idnRegistrationResolution: integer("idn_registration_resolution", { mode: "boolean" }).notNull().default(true),
    dnssecEnabled: integer("dnssec_enabled", { mode: "boolean" }).notNull().default(false),
    registryExpiresAt: integer("registry_expires_at"),
    createdAt,
    updatedAt,
  },
  (t) => [uniqueIndex("suffixes_etld_key").on(t.etld)],
);

export const reservedLabels = sqliteTable(
  "reserved_labels",
  {
    id: text("id").primaryKey(),
    label: text("label").notNull(),
    etld: text("etld"), // null = global
    reason: text("reason").notNull(),
    createdAt,
  },
  (t) => [uniqueIndex("reserved_labels_key").on(t.label, t.etld)],
);

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["register", "renew", "release"] }).notNull(),
    status: text("status", { enum: ["created", "points_locked", "completed", "failed", "refunded"] }).notNull().default("created"),
    fqdn: text("fqdn").notNull(),
    pointsDelta: integer("points_delta").notNull(), // negative charge / positive refund
    idempotencyKey: text("idempotency_key").notNull(), // stable per user action → gateway x-registrar-delivery
    gatewayRef: text("gateway_ref"),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("orders_idem_key").on(t.idempotencyKey),
    index("orders_user_idx").on(t.userId, t.createdAt),
    index("orders_status_idx").on(t.status),
  ],
);

export const domains = sqliteTable(
  "domains",
  {
    id: text("id").primaryKey(),
    fqdn: text("fqdn").notNull(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    holderId: text("holder_id").notNull().references(() => contacts.id),
    suffixId: text("suffix_id").notNull().references(() => suffixes.id),
    /** mirror of the registry state machine (docs/PLAN.md §4.2) */
    status: text("status", { enum: ["pending_register", "active", "expired", "suspended", "failed", "released", "banned"] }).notNull().default("pending_register"),
    registeredAt: integer("registered_at"),
    expiresAt: integer("expires_at"),
    gatewayDomainId: text("gateway_domain_id"),
    handle: text("handle"), // WHOIS handle mirror (reconciliation repair point)
    whoisVerifyDeadlineAt: integer("whois_verify_deadline_at"),
    whoisHoldAt: integer("whois_hold_at"),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("domains_fqdn_key").on(t.fqdn),
    index("domains_user_idx").on(t.userId, t.createdAt),
    index("domains_status_idx").on(t.status, t.expiresAt),
  ],
);

/* ----------------------------------- DNS ---------------------------------- */

export const dnsZones = sqliteTable(
  "dns_zones",
  {
    id: text("id").primaryKey(),
    fqdn: text("fqdn").notNull(),
    domainId: text("domain_id").notNull().references(() => domains.id, { onDelete: "cascade" }),
    /** mirror of registry convergence (dns.zone.status webhook + zone.status polling) */
    syncStatus: text("sync_status", { enum: ["pending", "syncing", "synced", "failed"] }).notNull().default("pending"),
    suspended: integer("suspended", { mode: "boolean" }).notNull().default(false),
    suspendReason: text("suspend_reason"),
    dnssec: integer("dnssec", { mode: "boolean" }).notNull().default(false),
    createdAt,
    updatedAt,
  },
  (t) => [uniqueIndex("dns_zones_fqdn_key").on(t.fqdn), index("dns_zones_domain_idx").on(t.domainId)],
);

export const dnsRecords = sqliteTable(
  "dns_records",
  {
    id: text("id").primaryKey(),
    zoneId: text("zone_id").notNull().references(() => dnsZones.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // A|AAAA|CNAME|MX|TXT|SRV|CAA|PTR|NS
    name: text("name").notNull(), // FQDN form; apex = the fqdn itself
    content: text("content").notNull(),
    ttl: integer("ttl").notNull().default(3600),
    priority: integer("priority"),
    disabled: integer("disabled", { mode: "boolean" }).notNull().default(false),
    createdAt,
    updatedAt,
  },
  (t) => [index("dns_records_zone_idx").on(t.zoneId)],
);

/* ---------------------------------- abuse --------------------------------- */

export const abuseReports = sqliteTable(
  "abuse_reports",
  {
    id: text("id").primaryKey(), // ticket id shown in-site; also the registry _portalTicketId anchor
    lookupCode: text("lookup_code").notNull(), // second factor for status queries
    fqdn: text("fqdn").notNull(),
    categories: text("categories").notNull(), // JSON string[]
    description: text("description").notNull(),
    evidenceUrls: text("evidence_urls").notNull().default("[]"), // JSON https[] ≤5
    status: text("status", { enum: ["open", "investigating", "resolved", "rejected"] }).notNull().default("open"),
    handlingNote: text("handling_note"),
    reporterIpHash: text("reporter_ip_hash"), // data minimization (docs/PLAN.md §6)
    createdAt,
    updatedAt,
  },
  (t) => [index("abuse_status_idx").on(t.status), index("abuse_fqdn_idx").on(t.fqdn)],
);

/* ------------------------------- audit & settings -------------------------- */

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id"), // null = system
    actorIp: text("actor_ip"),
    action: text("action").notNull(), // user.banned / points.adjusted / ...
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    diff: text("diff"), // JSON
    createdAt,
  },
  (t) => [index("audit_target_idx").on(t.targetType, t.targetId), index("audit_created_idx").on(t.createdAt)],
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(), // JSON-encoded scalar/object
  updatedBy: text("updated_by"),
  updatedAt,
});

/* --------------------------- infrastructure tables -------------------------- */

/** Outbound webhook ledger: `delivery_id` unique → replay-safe consumption. */
export const gatewayDeliveries = sqliteTable(
  "gateway_deliveries",
  {
    id: text("id").primaryKey(), // registry deliveryId
    eventType: text("event_type").notNull(),
    payload: text("payload").notNull(), // raw JSON (tolerated extra fields preserved)
    receivedAt: createdAt,
  },
  (t) => [index("gateway_deliveries_type_idx").on(t.eventType, t.receivedAt)],
);

/** D1 persistent queue (docs/ARCHITECTURE.md §6): claim-by-conditional-UPDATE. */
export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(), // order.timeout | dns.sync | sweep.expiry | reconcile.domains | ...
    payload: text("payload").notNull(), // JSON
    status: text("status", { enum: ["pending", "running", "done", "dead"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    runAt: integer("run_at").notNull(),
    lastError: text("last_error"),
    createdAt,
    updatedAt,
  },
  (t) => [index("jobs_claim_idx").on(t.status, t.runAt)],
);
