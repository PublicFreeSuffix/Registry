"use client";

/** src/components/language-switcher.tsx — flag dropdown locale picker (cookie-persisted). */

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Languages } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FlagIcon, type FlagCode } from "@/components/flag-icon";
import { LOCALES, LOCALE_COOKIE, LOCALE_META, type Locale } from "@/lib/i18n";

export function LanguageSwitcher({ locale, label }: { locale: Locale; label: string }) {
  const router = useRouter();
  const pick = (next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    router.refresh();
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground outline-none transition-colors hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Languages className="size-4" />
        <FlagIcon code={LOCALE_META[locale].flag as FlagCode} />
        <ChevronsUpDown className="size-3 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {LOCALES.map((l) => (
          <DropdownMenuItem key={l} onClick={() => pick(l)} className="justify-between">
            <span className="inline-flex items-center gap-2.5">
              <FlagIcon code={LOCALE_META[l].flag as FlagCode} />
              {LOCALE_META[l].name}
            </span>
            {l === locale && <Check className="size-4 opacity-70" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
