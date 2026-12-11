import * as React from "react";
import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "flex min-h-20 w-full rounded-md border border-transparent bg-muted px-3.5 py-2.5 text-[15px] transition-colors placeholder:text-muted-foreground focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
