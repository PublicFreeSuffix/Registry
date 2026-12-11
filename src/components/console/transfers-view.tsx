"use client";

/**
 * TransfersView — outbound transfer codes (one-time, 7 days) and inbound
 * confirmations. Transfers are free of points; WHOIS contact rebinds inline.
 */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDialogs } from "@/components/dialog-host";
import { api, errText } from "@/lib/api-client";
import type { Dict } from "@/lib/i18n";

type DomainRow = { fqdn: string; status: string; expiresAt: number | null };
type Holder = { id: string; label: string; email: string };

export function TransfersView({ t }: { t: Dict }) {
  const dlg = useDialogs();
  const [domains, setDomains] = React.useState<DomainRow[]>([]);
  const [holders, setHolders] = React.useState<Holder[]>([]);
  const [outFqdn, setOutFqdn] = React.useState("");
  const [code, setCode] = React.useState<string | null>(null);
  const [inFqdn, setInFqdn] = React.useState("");
  const [inCode, setInCode] = React.useState("");
  const [inHolder, setInHolder] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    (async () => {
      try {
        const [dl, hl] = await Promise.all([
          api<{ items: DomainRow[] }>("GET", "/api/me/domains?limit=100"),
          api<{ holders: Holder[] }>("GET", "/api/me/holders"),
        ]);
        const live = dl.items.filter((x) => x.status !== "released");
        setDomains(live);
        setHolders(hl.holders);
        if (live.length > 0) setOutFqdn((p) => p || live[0]!.fqdn);
        if (hl.holders.length > 0) setInHolder((p) => p || hl.holders[0]!.id);
      } catch (e) {
        toast.error(errText(e));
      }
    })();
  }, []);

  async function generate() {
    if (!outFqdn) return toast.error("no transferable domain");
    try {
      const r = await api<{ code: string }>("POST", "/api/me/transfers", { fqdn: outFqdn });
      setCode(r.code);
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function cancel() {
    if (!outFqdn) return toast.error("no domain selected");
    const ok = await dlg.confirm("Cancel pending transfer?", { message: "The generated code stops working immediately.", okLabel: "Cancel transfer", danger: true });
    if (!ok) return;
    try {
      await api("POST", "/api/me/transfers/cancel", { fqdn: outFqdn });
      setCode(null);
      toast.success("transfer cancelled");
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function confirmTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!inFqdn.trim() || !inCode.trim()) return toast.error("domain and code are required");
    if (!inHolder) return toast.error("create a holder profile first");
    setBusy(true);
    try {
      await api("POST", "/api/me/transfers/confirm", { fqdn: inFqdn.trim(), code: inCode.trim(), holderId: inHolder });
      await dlg.alert("Transfer confirmed", `${inFqdn.trim()} is now yours.`);
      location.reload();
    } catch (e) {
      toast.error(errText(e));
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t.transferOut}</CardTitle>
          <CardDescription>One-time code, shown once, valid 7 days. Transfers are free of points.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t.myDomains} htmlFor="txOut" className="w-80">
              <Select value={outFqdn} onValueChange={(v) => { setOutFqdn(v); setCode(null); }}>
                <SelectTrigger id="txOut" className="w-full"><SelectValue placeholder={domains.length === 0 ? "no owned domains" : "pick domain"} /></SelectTrigger>
                <SelectContent>
                  {domains.map((d) => <SelectItem key={d.fqdn} value={d.fqdn}>{d.fqdn}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Button variant="brand" onClick={generate}>Generate code</Button>
            <Button variant="ghost" onClick={cancel}>Cancel pending transfer</Button>
          </div>
          {code && (
            <div className="flex flex-wrap items-center gap-2.5 rounded-md bg-brand/10 px-4 py-2.5 text-sm text-brand" role="status">
              <span>transfer code (shown once, 7 days):</span>
              <code className="rounded-md bg-card px-2 py-0.5 font-mono text-xs">{code}</code>
              <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard.writeText(code); toast.success("Copied ✓"); }}>{t.copy}</Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.transferIn}</CardTitle>
          <CardDescription>Ownership moves immediately; the registry WHOIS contact is rebound in the same flow.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={confirmTransfer} className="grid items-end gap-3.5 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Field label="Domain" htmlFor="txInFqdn"><Input id="txInFqdn" value={inFqdn} onChange={(e) => setInFqdn(e.target.value)} placeholder="myname.etld" className="font-mono" spellCheck={false} /></Field>
            <Field label="Transfer code" htmlFor="txInCode"><Input id="txInCode" value={inCode} onChange={(e) => setInCode(e.target.value)} className="font-mono" spellCheck={false} /></Field>
            <Field label={t.holderLabel} htmlFor="txInHolder">
              <Select value={inHolder} onValueChange={setInHolder}>
                <SelectTrigger id="txInHolder" className="w-full"><SelectValue placeholder={holders.length === 0 ? "create a holder first" : "pick holder"} /></SelectTrigger>
                <SelectContent>
                  {holders.map((h) => <SelectItem key={h.id} value={h.id}>{h.label + " <" + h.email + ">"}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Button type="submit" variant="brand" disabled={busy} className="sm:mb-[1px]">Confirm</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
