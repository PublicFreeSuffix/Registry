"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { api, errText } from "@/lib/api-client";

const STEPS: Step[] = [
  {
    key: "brand",
    title: "Brand",
    hint: "Public-facing name shown in the header, docs and notices.",
    fields: [
      { id: "brandName", label: "Brand name", placeholder: "Acme Registry" },
      { id: "brandCopyright", label: "Copyright line", placeholder: "© Acme" },
    ],
  },
  { key: "contact", title: "Contact", hint: "Shown on public pages for general inquiries.", fields: [{ id: "contactEmail", label: "Contact email", type: "email", placeholder: "hello@example.com" }] },
  { key: "abuse", title: "Abuse", hint: "Published abuse contact; reports are tracked with hashed reporter IPs.", fields: [{ id: "abuseEmail", label: "Abuse email", type: "email", placeholder: "abuse@example.com" }] },
  { key: "forum", title: "Forum", hint: "Community link (optional).", fields: [{ id: "forumUrl", label: "Forum URL", type: "url", placeholder: "https://forum.example.com" }] },
  { key: "telegram", title: "Telegram", hint: "Community link (optional).", fields: [{ id: "telegramUrl", label: "Telegram URL", type: "url", placeholder: "https://t.me/example" }] },
  {
    key: "seus",
    title: "SEUS gateway",
    hint: "The registry gateway this portal drives. Enter the gateway base URL (no path — /api/internal/registrar is appended automatically). Secrets must be ≥32 chars; both secrets are the portal↔gateway HMAC pair.",
    fields: [
      { id: "gatewayUrl", label: "Gateway URL", placeholder: "https://s.eus" },
      { id: "gatewaySecret", label: "Gateway secret", type: "password", hint: "≥32 chars — same as SEUS env REGISTRAR_PORTAL_SECRET" },
      { id: "gatewayCallbackSecret", label: "Callback secret", type: "password", hint: "same value as gateway secret in the standard wiring" },
    ],
  },
];

type StepField = { id: string; label: string; type?: string; placeholder?: string; hint?: string };
type Step = { key: string; title: string; hint: string; fields: StepField[] };

export function SetupWizard({ completed }: { completed: string[] }) {
  const router = useRouter();
  const [done, setDone] = React.useState<string[]>(completed);
  const [current, setCurrent] = React.useState<string>(() => STEPS.find((s) => !completed.includes(s.key))?.key ?? STEPS[0]!.key);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const step: Step = STEPS.find((s) => s.key === current) ?? STEPS[0]!;
  const set = (id: string, v: string) => setValues((prev) => ({ ...prev, [id]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { step: step.key };
      for (const f of step.fields) {
        const v = values[f.id]?.trim();
        if (v) payload[f.id] = v;
      }
      const res = await api<{ allDone?: boolean; completedSteps?: string[] }>("POST", "/api/setup/step", payload);
      if (res.allDone) {
        location.href = "/";
        return;
      }
      if (res.completedSteps) setDone(res.completedSteps);
      const next = STEPS.find((s) => !res.completedSteps?.includes(s.key)) ?? STEPS[0]!;
      setCurrent(next.key);
      router.refresh();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <Card>
        <CardContent className="pt-5">
          <ol role="list">
            {STEPS.map((s, i) => {
              const isDone = done.includes(s.key);
              const isCurrent = s.key === current;
              return (
                <li
                  key={s.key}
                  className={cn(
                    "flex items-center gap-3 border-b py-2.5 text-sm last:border-b-0",
                    isDone && "text-foreground",
                    isCurrent && "font-semibold text-foreground",
                    !isDone && !isCurrent && "text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full font-mono text-xs",
                      isDone && "bg-[rgba(52,199,89,.16)] font-bold text-[var(--success)]",
                      isCurrent && "bg-[rgba(0,113,227,.12)] font-bold text-brand",
                      !isDone && !isCurrent && "bg-secondary text-muted-foreground",
                    )}
                  >
                    {isDone ? "✓" : i + 1}
                  </span>
                  {s.title}
                </li>
              );
            })}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-5">
          <h2 className="text-lg font-semibold tracking-tight">{step.title}</h2>
          <p className="mb-4 text-[13px] text-muted-foreground">{step.hint}</p>
          <form onSubmit={save} className="grid gap-3.5 sm:grid-cols-2">
            {step.fields.map((f) => (
              <Field key={f.id} label={f.label} hint={f.hint} htmlFor={f.id} className={f.id.startsWith("gateway") ? "sm:col-span-2" : undefined}>
                <Input
                  id={f.id}
                  type={f.type ?? "text"}
                  placeholder={f.placeholder ?? ""}
                  value={values[f.id] ?? ""}
                  onChange={(e) => set(f.id, e.target.value)}
                  autoComplete={f.type === "password" ? "new-password" : "off"}
                  spellCheck={false}
                />
              </Field>
            ))}
            <div className="flex items-center gap-3 sm:col-span-2">
              <Button type="submit" variant="brand" disabled={busy}>
                {done.includes(step.key) ? "Save changes" : "Save & continue"}
              </Button>
              {error && <span className="text-sm font-medium text-destructive">{error}</span>}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
