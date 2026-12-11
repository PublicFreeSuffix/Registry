/** modules/domains/types — domain mirror status machine (docs/PLAN.md §4.2). */

export type DomainStatus = "pending_register" | "active" | "expired" | "suspended" | "failed" | "released" | "banned";

/** Registry status (domain.list / webhooks) → portal mirror status. */
export function mapRegistryStatus(registryStatus: string): DomainStatus {
  switch (registryStatus) {
    case "active":
      return "active";
    case "expired":
      return "expired";
    case "suspended":
      return "suspended";
    case "released":
      return "released";
    default:
      return "active";
  }
}

/** LDH label rule (docs/PLAN.md §5): lowercase ASCII letters/digits/hyphens. */
export const LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
