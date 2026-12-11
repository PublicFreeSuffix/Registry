"use client";

/**
 * src/components/cookie-consent.tsx — GDPR cookie consent banner.
 * Categories: essential (always on), preferences, analytics. The decision is
 * persisted in a first-party cookie (1y) and reported to /api/public/consent
 * for a demonstrable audit trail. Re-open via the "cookie-consent:open"
 * window event (footer/nav button).
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

export const CONSENT_COOKIE = "cookie_consent";

export interface ConsentState {
  preferences: boolean;
  analytics: boolean;
  ts: number;
}

type Labels = {
  title: string;
  notice: string;
  acceptAll: string;
  reject: string;
  prefs: string;
  save: string;
  necessary: string;
  necessaryDesc: string;
  preferences: string;
  preferencesDesc: string;
  analytics: string;
  analyticsDesc: string;
};

export function readConsent(): ConsentState | null {
  if (typeof document === "undefined") return null;
  const raw = document.cookie.split("; ").find((c) => c.startsWith(CONSENT_COOKIE + "="));
  if (!raw) return null;
  try {
    const v = JSON.parse(decodeURIComponent(raw.split("=")[1] ?? "")) as ConsentState;
    if (typeof v.preferences !== "boolean" || typeof v.analytics !== "boolean") return null;
    return v;
  } catch {
    return null;
  }
}

function writeConsent(state: ConsentState) {
  document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(state))}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
  // audit trail (best-effort; never blocks the UI)
  fetch("/api/public/consent", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(state),
  }).catch(() => {});
}

export function CookieConsent({ labels }: { labels: Labels }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [showPrefs, setShowPrefs] = React.useState(false);
  const [prefs, setPrefs] = React.useState({ preferences: false, analytics: false });

  React.useEffect(() => {
    const existing = readConsent();
    if (!existing) setOpen(true);
    else setPrefs({ preferences: existing.preferences, analytics: existing.analytics });
    const reopen = () => setOpen(true);
    window.addEventListener("cookie-consent:open", reopen);
    return () => window.removeEventListener("cookie-consent:open", reopen);
  }, []);

  const commit = (state: { preferences: boolean; analytics: boolean }) => {
    writeConsent({ ...state, ts: Date.now() });
    setOpen(false);
    router.refresh();
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label={labels.title}
      className="fixed inset-x-0 bottom-0 z-[60] border-t bg-background/95 backdrop-blur-xl"
    >
      <div className="mx-auto max-w-5xl px-5 py-4">
        <h2 className="text-sm font-semibold">{labels.title}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{labels.notice}</p>

        {showPrefs && (
          <div className="mt-3 space-y-2.5 rounded-lg border p-3.5">
            <div className="flex items-start gap-3">
              <Checkbox id="cc-necessary" checked disabled className="mt-0.5" />
              <div>
                <Label htmlFor="cc-necessary" className="text-[13px]">{labels.necessary}</Label>
                <p className="text-xs text-muted-foreground">{labels.necessaryDesc}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="cc-preferences"
                checked={prefs.preferences}
                onCheckedChange={(v) => setPrefs((p) => ({ ...p, preferences: v === true }))}
                className="mt-0.5"
              />
              <div>
                <Label htmlFor="cc-preferences" className="text-[13px]">{labels.preferences}</Label>
                <p className="text-xs text-muted-foreground">{labels.preferencesDesc}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="cc-analytics"
                checked={prefs.analytics}
                onCheckedChange={(v) => setPrefs((p) => ({ ...p, analytics: v === true }))}
                className="mt-0.5"
              />
              <div>
                <Label htmlFor="cc-analytics" className="text-[13px]">{labels.analytics}</Label>
                <p className="text-xs text-muted-foreground">{labels.analyticsDesc}</p>
              </div>
            </div>
          </div>
        )}

        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <Button variant="brand" size="sm" onClick={() => commit({ preferences: true, analytics: true })}>
            {labels.acceptAll}
          </Button>
          {!showPrefs && (
            <Button variant="outline" size="sm" onClick={() => commit({ preferences: false, analytics: false })}>
              {labels.reject}
            </Button>
          )}
          {showPrefs ? (
            <Button size="sm" onClick={() => commit(prefs)}>
              {labels.save}
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setShowPrefs(true)}>
              {labels.prefs}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Footer/nav entry point to revisit the consent choices (GDPR withdrawal). */
export function CookieSettingsButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("cookie-consent:open"))}
      className="rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
    >
      {label}
    </button>
  );
}
