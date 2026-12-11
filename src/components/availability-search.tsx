"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, errText } from "@/lib/api-client";

type CheckResult = { fqdnUnicode: string; available: boolean; reason?: string; premium?: boolean };

export function AvailabilitySearch({ suffixes, checkLabel, nameLabel, placeholder }: { suffixes: string[]; checkLabel: string; nameLabel: string; placeholder?: string }) {
  const [label, setLabel] = React.useState("");
  const [suffix, setSuffix] = React.useState(suffixes[0] ?? "");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<CheckResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!label.trim()) {
      setError(nameLabel);
      return;
    }
    setBusy(true);
    try {
      setResult(await api<CheckResult>("POST", "/api/public/availability", { query: label.trim().toLowerCase(), suffix }));
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl">
      <form onSubmit={check} className="flex items-center gap-2 rounded-full border bg-card py-1.5 pl-5 pr-1.5 shadow-sm">
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={placeholder ?? "example"}
          aria-label={nameLabel}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="min-w-16 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:bg-transparent focus-visible:ring-0 focus-visible:border-0"
        />
        <select
          value={suffix}
          onChange={(e) => setSuffix(e.target.value)}
          aria-label="suffix"
          className="h-9 max-w-40 rounded-md border-0 bg-transparent px-1 text-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
        >
          {suffixes.map((s) => (
            <option key={s} value={s}>
              .{s}
            </option>
          ))}
        </select>
        <Button type="submit" variant="brand" className="rounded-full" disabled={busy}>
          {checkLabel}
        </Button>
      </form>
      {result && (
        <div
          className={
            "mt-4 rounded-xl px-4 py-2.5 text-sm font-medium " +
            (result.available ? "bg-[rgba(52,199,89,.16)] text-[var(--success)]" : "bg-[rgba(255,59,48,.12)] text-destructive")
          }
          role="status"
        >
          {result.fqdnUnicode} — {result.available ? "available" + (result.premium ? " (premium)" : "") : (result.reason ?? "taken")}
        </div>
      )}
      {error && <div className="mt-4 rounded-xl bg-[rgba(255,59,48,.12)] px-4 py-2.5 text-sm font-medium text-destructive" role="alert">{error}</div>}
    </div>
  );
}
