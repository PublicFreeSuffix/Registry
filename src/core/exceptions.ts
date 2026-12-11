/**
 * core/exceptions.ts — AppError hierarchy + error-code closed set + envelope
 * mapping. Business failures ALWAYS throw AppError; the global handler maps
 * them to the unified envelope (docs/ARCHITECTURE.md §1). The closed set is
 * styled after the gateway protocol codes; gateway relays registry codes
 * verbatim (never re-translates domain codes) and registry-only codes are
 * tolerated as retryable (additive-minor tolerance, docs/PROTOCOL.md §3.1).
 */

export const ErrorCode = {
  // transport / envelope
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  internal_error: 500,
  unavailable: 503,
  // onboarding / settings
  setup_required: 503,
  // auth / users
  session_expired: 401,
  invite_invalid: 400,
  invite_exhausted: 400,
  user_banned: 403,
  user_not_deletable: 409,
  oauth_state_invalid: 400,
  turnstile_failed: 400,
  // holders / domains / orders
  holder_referenced: 409,
  domain_taken: 409,
  domain_reserved: 409,
  domain_not_orderable: 409,
  domain_not_renewable: 409,
  domain_not_releasable: 409,
  domain_cap_reached: 409,
  domain_invalid_label: 400,
  order_failed: 402,
  insufficient_points: 402,
  transfer_invalid: 400,
  transfer_state_conflict: 409,
  // dns
  dns_record_invalid: 400,
  dns_zone_not_found: 404,
  dns_zone_suspended: 409,
  dns_batch_invalid: 400,
  dns_apex_ns_forbidden: 400,
  // suffixes
  suffix_not_found: 404,
  suffix_disabled: 409,
  suffix_cap_reached: 409,
  reserved_label: 409,
  // abuse
  abuse_invalid: 400,
  abuse_not_found: 404,
  // admin
  admin_only: 403,
  super_admin_only: 403,
  audit_required: 400,
  // account / bindings (account center)
  holder_label_taken: 409,
  oauth_already_linked: 409,
  oauth_link_conflict: 409,
  oauth_last_binding: 409,
  decommission_blocked: 409,
} as const;

export type ErrorCodeKey = keyof typeof ErrorCode;

export class AppError extends Error {
  readonly code: ErrorCodeKey | (string & {});
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCodeKey, message?: string, details?: unknown) {
    super(message ?? code);
    this.name = "AppError";
    this.code = code;
    this.status = ErrorCode[code];
    this.details = details;
  }
}

/** Registry-relayed error (code comes from the registry closed set — not ours). */
export class GatewayError extends Error {
  readonly code: string;
  readonly status: number;
  readonly terminal: boolean;
  constructor(code: string, status: number, terminal: boolean) {
    super(`registry: ${code}`);
    this.name = "GatewayError";
    this.code = code;
    this.status = status;
    this.terminal = terminal;
  }
}

/** Terminal codes per docs/PROTOCOL.md §3.1 (closed set; unknown → retryable). */
export const REGISTRY_TERMINAL_CODES = new Set([
  "domain_taken", "domain_reserved", "domain_invalid_label", "domain_label_idn_disabled",
  "domain_prealloc_reserved", "domain_suffix_disabled", "domain_suffix_limit_reached",
  "domain_max_years", "domain_limit_reached", "domain_expired", "domain_released",
  "whois_required", "whois_contact_limit_reached", "whois_contact_in_use",
  "byos_admin_disabled", "byos_low_expiry_hold", "byos_suffix_private",
  "byos_dnssec_unsupported", "byos_agreement_required", "ns_hosted_suffix",
  "ns_authorization_required", "whois_reason_required",
  "bad_request", "forbidden", "not_found", "whois_verify_invalid",
]);

export function isTerminalRegistryCode(code: string): boolean {
  return REGISTRY_TERMINAL_CODES.has(code);
}

/** Map any thrown value to the unified failure envelope shape. */
export function toEnvelope(err: unknown): { status: number; body: { ok: false; error: { code: string; message: string; details?: unknown; terminal?: boolean } } } {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: { ok: false, error: { code: err.code as string, message: err.message, details: err.details } },
    };
  }
  if (err instanceof GatewayError) {
    return {
      status: err.status,
      body: { ok: false, error: { code: err.code, message: err.message, terminal: err.terminal } },
    };
  }
  console.error("[registry] unhandled error:", err);
  return { status: 500, body: { ok: false, error: { code: "internal_error", message: "internal error" } } };
}
