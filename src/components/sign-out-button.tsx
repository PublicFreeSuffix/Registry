"use client";

import { Button } from "@/components/ui/button";

export function SignOutButton({ label }: { label: string }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={async () => {
        await fetch("/api/auth/signout", { method: "POST" });
        location.href = "/";
      }}
    >
      {label}
    </Button>
  );
}
