"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Input } from "./input";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out" />
      <DialogPrimitive.Content
        className={cn(
          "fixed left-1/2 top-1/2 z-50 w-[min(92vw,380px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-2xl border bg-card shadow-lg focus:outline-none",
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* iOS-alert layout: centered title/message, hairline-split full-width buttons */
function DialogBody({ title, message, children }: { title: string; message?: string; children?: React.ReactNode }) {
  return (
    <div className="px-5 pt-5 pb-3">
      <DialogPrimitive.Title className="text-center text-[17px] font-semibold">{title}</DialogPrimitive.Title>
      {message ? <DialogPrimitive.Description className="mt-1.5 text-center text-[13px] text-muted-foreground [overflow-wrap:anywhere]">{message}</DialogPrimitive.Description> : null}
      {children}
    </div>
  );
}

export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogBody, Button as DialogButton, Input as DialogInput };
