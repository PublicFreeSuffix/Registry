"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/** Segmented-control tabs (Apple style): client-state driven, no dependency. */
function SegmentedTabs({ tabs, value, onChange, className }: {
  tabs: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={cn("inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-secondary/70 p-1", className)}>
      {tabs.map((t) => {
        const active = t.key === value;
        return (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.key)}
            className={cn(
              "min-h-8 rounded-lg px-3.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring",
              active ? "bg-card text-foreground font-semibold shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export { SegmentedTabs };
