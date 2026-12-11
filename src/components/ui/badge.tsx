import * as React from "react";
import { cn } from "@/lib/utils";

function Badge({ className, variant = "default", ...props }: React.ComponentProps<"span"> & { variant?: "default" | "ok" | "bad" | "muted" | "brand" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        variant === "default" && "bg-secondary text-secondary-foreground",
        variant === "ok" && "bg-[rgba(52,199,89,.16)] text-[var(--success)]",
        variant === "bad" && "bg-[rgba(255,59,48,.12)] text-destructive",
        variant === "brand" && "bg-[rgba(0,113,227,.12)] text-brand",
        variant === "muted" && "bg-muted text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Badge };
