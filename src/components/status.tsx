import { Badge } from "@/components/ui/badge";

/** Shared status badge + date formatters for console & admin views. */

export function StatusBadge({ status }: { status: string }) {
  if (status === "active" || status === "completed") return <Badge variant="ok">{status}</Badge>;
  if (["banned", "suspended", "expired", "released", "failed"].includes(status)) return <Badge variant="bad">{status}</Badge>;
  return <Badge variant="muted">{status}</Badge>;
}

export function fmtDate(ms: number | null | undefined) {
  return ms ? new Date(ms).toISOString().slice(0, 10) : "—";
}

export function fmtDateTime(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}
