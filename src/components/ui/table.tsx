import * as React from "react";
import { cn } from "@/lib/utils";

function TableWrap({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("relative w-full overflow-x-auto rounded-lg border", className)} {...props} />;
}
function Table({ className, ...props }: React.ComponentProps<"table">) {
  return <table className={cn("w-full caption-bottom border-collapse text-[13px]", className)} {...props} />;
}
function THead({ className, ...props }: React.ComponentProps<"thead">) {
  return <thead className={cn("[&_tr]:border-b", className)} {...props} />;
}
function TBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}
function TR({ className, ...props }: React.ComponentProps<"tr">) {
  return <tr className={cn("border-b transition-colors hover:bg-muted/60", className)} {...props} />;
}
function TH({ className, ...props }: React.ComponentProps<"th">) {
  return <th className={cn("h-9 whitespace-nowrap bg-muted px-3.5 text-left align-middle text-[11px] font-semibold uppercase tracking-wider text-muted-foreground", className)} {...props} />;
}
function TD({ className, ...props }: React.ComponentProps<"td">) {
  return <td className={cn("px-3.5 py-2.5 align-middle [overflow-wrap:anywhere]", className)} {...props} />;
}
function EmptyRow({ cols, children }: { cols: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={cols} className="px-3.5 py-8 text-center text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

export { TableWrap, Table, THead, TBody, TR, TH, TD, EmptyRow };
