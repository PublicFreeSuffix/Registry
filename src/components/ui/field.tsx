import * as React from "react";
import { Label } from "./label";
import { cn } from "@/lib/utils";

/** Labeled form field primitive: label + control + optional hint (placeholders are not labels). */
function Field({ label, hint, htmlFor, children, className }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <span className="text-xs text-muted-foreground/70">{hint}</span> : null}
    </div>
  );
}

export { Field };
