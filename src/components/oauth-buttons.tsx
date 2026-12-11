"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const GITHUB_MARK = (
  <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4 fill-current">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

export function OAuthButtons({ providers, inviteCodeLabel }: { providers: string[]; inviteCodeLabel: string }) {
  const [invite, setInvite] = React.useState("");
  function start(provider: string) {
    const qs = new URLSearchParams();
    if (invite.trim()) qs.set("invite", invite.trim());
    const token = (document.querySelector('[name="cf-turnstile-response"]') as HTMLInputElement | null)?.value;
    if (token) qs.set("turnstile", token);
    location.href = `/auth/${provider}/start` + (qs.toString() ? `?${qs.toString()}` : "");
  }
  return (
    <div className="w-full">
      <Field label={inviteCodeLabel} hint="required for first-time sign-up only" htmlFor="invite" className="mb-2 text-left">
        <Input id="invite" value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="XXXX-XXXX" className="font-mono" autoComplete="off" spellCheck={false} />
      </Field>
      {providers.length === 0 ? (
        <div className="rounded-xl bg-[rgba(255,59,48,.12)] px-4 py-2.5 text-sm font-medium text-destructive">no OAuth provider configured</div>
      ) : (
        providers.map((p) => {
          const label = `Continue with ${p[0]!.toUpperCase()}${p.slice(1)}`;
          return (
            <Button key={p} variant="brand" size="lg" className="mt-2.5 w-full" onClick={() => start(p)} aria-label={label}>
              {p.toLowerCase() === "github" ? GITHUB_MARK : null}
              {label}
            </Button>
          );
        })
      )}
    </div>
  );
}
