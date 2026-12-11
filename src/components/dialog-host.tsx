"use client";

/**
 * Promise-based dialog system (replaces alert/confirm/prompt): one radix
 * <Dialog> host + a React context of async helpers. All strings render as
 * text nodes — user-derived data never becomes HTML.
 */

import * as React from "react";
import { Dialog, DialogContent, DialogBody } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type DialogRequest =
  | { kind: "alert"; title: string; message?: string; okLabel?: string }
  | { kind: "confirm"; title: string; message?: string; okLabel?: string; danger?: boolean }
  | { kind: "prompt"; title: string; message?: string; placeholder?: string; value?: string; type?: string; okLabel?: string };

type Resolve = (v: string | boolean) => void;

const DialogCtx = React.createContext<{
  alert: (title: string, message?: string, okLabel?: string) => Promise<void>;
  confirm: (title: string, opts?: { message?: string; okLabel?: string; danger?: boolean }) => Promise<boolean>;
  prompt: (title: string, opts?: { message?: string; placeholder?: string; value?: string; type?: string; okLabel?: string }) => Promise<string | null>;
} | null>(null);

export function useDialogs() {
  const ctx = React.useContext(DialogCtx);
  if (!ctx) throw new Error("useDialogs must be used inside <DialogHost>");
  return ctx;
}

export function DialogHost({ children }: { children: React.ReactNode }) {
  const [req, setReq] = React.useState<DialogRequest | null>(null);
  const resolver = React.useRef<Resolve | null>(null);

  const open = React.useCallback((r: DialogRequest): Promise<string | boolean> => {
    return new Promise((resolve) => {
      resolver.current = resolve;
      setReq(r);
    });
  }, []);

  const finish = React.useCallback((v: string | boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setReq(null);
  }, []);

  const api = React.useMemo(
    () => ({
      alert: async (title: string, message?: string, okLabel?: string) => {
        await open({ kind: "alert", title, message, okLabel });
      },
      confirm: async (title: string, opts?: { message?: string; okLabel?: string; danger?: boolean }) => {
        return (await open({ kind: "confirm", title, ...opts })) === true;
      },
      prompt: async (title: string, opts?: { message?: string; placeholder?: string; value?: string; type?: string; okLabel?: string }) => {
        const v = await open({ kind: "prompt", title, ...opts });
        return typeof v === "string" ? v : null;
      },
    }),
    [open],
  );

  return (
    <DialogCtx.Provider value={api}>
      {children}
      <Dialog open={req !== null} onOpenChange={(o) => { if (!o) finish(req?.kind === "prompt" ? "" : false); }}>
        {req && (
          <DialogContent onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); finish(req.kind === "prompt" ? (document.getElementById("dlg-input") as HTMLInputElement | null)?.value ?? "" : true); } }}>
            <DialogBody title={req.title} message={req.message}>
              {req.kind === "prompt" && (
                <Input
                  id="dlg-input"
                  autoFocus
                  type={req.type ?? "text"}
                  placeholder={req.placeholder}
                  defaultValue={req.value ?? ""}
                  className="my-2"
                />
              )}
            </DialogBody>
            <div className="flex border-t">
              {req.kind !== "alert" && (
                <Button variant="ghost" className="h-12 flex-1 rounded-none border-r text-brand" onClick={() => finish(req.kind === "prompt" ? "" : false)}>
                  Cancel
                </Button>
              )}
              <Button
                variant={req.kind === "confirm" && req.danger ? "destructive" : "ghost"}
                className={"h-12 flex-1 rounded-none " + (req.kind === "confirm" && req.danger ? "" : "text-brand font-semibold")}
                onClick={() => finish(req.kind === "prompt" ? (document.getElementById("dlg-input") as HTMLInputElement | null)?.value ?? "" : true)}
              >
                {req.okLabel ?? (req.kind === "alert" ? "OK" : "Confirm")}
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </DialogCtx.Provider>
  );
}
