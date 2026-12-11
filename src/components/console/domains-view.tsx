"use client";

/**
 * DomainsView — register / renew / release. Self-fetching client view over
 * the /api/me JSON API; dialogs/toasts come from the shared DialogHost.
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDialogs } from "@/components/dialog-host";
import { StatusBadge, fmtDate } from "@/components/status";
import { api, errText } from "@/lib/api-client";
import type { Dict } from "@/lib/i18n";

export interface DomainsViewProps {
  t: Dict;
  suffixes: { etld: string; price1: number | null }[];
  onChanged?: () => void;
}

type DomainRow = { fqdn: string; status: string; expiresAt: number | null };
type Holder = { id: string; label: string; firstName: string; lastName: string; email: string; country: string; city: string; address1?: string | null; isDefault?: boolean };

export function DomainsView({ t, suffixes }: DomainsViewProps) {
  const dlg = useDialogs();
  const [domains, setDomains] = React.useState<DomainRow[]>([]);
  const [holders, setHolders] = React.useState<Holder[]>([]);
  const [balance, setBalance] = React.useState<number | null>(null);
  const [label, setLabel] = React.useState("");
  const [suffix, setSuffix] = React.useState(suffixes[0]?.etld ?? "");
  const [years, setYears] = React.useState("1");
  const [holderId, setHolderId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [banner, setBanner] = React.useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const reload = React.useCallback(async () => {
    const [me, dl, hl] = await Promise.all([
      api<{ balance: number }>("GET", "/api/me"),
      api<{ items: DomainRow[] }>("GET", "/api/me/domains?limit=100"),
      api<{ holders: Holder[] }>("GET", "/api/me/holders"),
    ]);
    setBalance(me.balance);
    setDomains(dl.items);
    setHolders(hl.holders);
  }, []);

  React.useEffect(() => {
    reload().catch((e) => toast.error(errText(e)));
  }, [reload]);

  React.useEffect(() => {
    if (holders.length > 0 && !holderId) setHolderId(holders.find((h) => h.isDefault)?.id ?? holders[0]!.id);
  }, [holders, holderId]);

  async function register(e: React.FormEvent) {
    e.preventDefault();
    setBanner(null);
    const clean = label.trim().toLowerCase();
    if (!clean || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(clean) || clean.length > 63) {
      setBanner({ kind: "err", text: "invalid label: letters, digits and inner hyphens only, 1–63 chars" });
      return;
    }
    const y = Math.floor(Number(years));
    if (!y || y < 1 || y > 10) {
      setBanner({ kind: "err", text: "years must be 1–10" });
      return;
    }
    if (!holderId) {
      setBanner({ kind: "err", text: "create a holder profile first (Holders page)" });
      return;
    }
    setBusy(true);
    try {
      const chk = await api<{ fqdnUnicode: string; available: boolean; reason?: string }>("POST", "/api/public/availability", { query: clean, suffix });
      if (!chk.available) {
        const ok = await dlg.confirm(chk.fqdnUnicode, { message: (chk.reason ?? "taken") + " — register anyway?", okLabel: "Register anyway", danger: true });
        if (!ok) return;
      }
      await api("POST", "/api/me/domains", { label: clean, suffix, years: y, holderId });
      setBanner({ kind: "ok", text: `${chk.fqdnUnicode} registered ✓` });
      toast.success("registered " + chk.fqdnUnicode);
      await reload();
    } catch (err) {
      setBanner({ kind: "err", text: errText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function renew(fqdn: string) {
    const months = await dlg.prompt("Renew " + fqdn, { message: "How many months (1–36)?", placeholder: "12", value: "12", type: "number", okLabel: t.renew });
    if (months === null) return;
    const m = Math.floor(Number(months));
    if (!m || m < 1 || m > 36) {
      toast.error("months must be 1–36");
      return;
    }
    try {
      await api("POST", "/api/me/domains/renew", { fqdn, months: m });
      toast.success(`${fqdn} renewed +${m}mo`);
      await reload();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function release(fqdn: string) {
    const ok = await dlg.confirm(`Release ${fqdn}?`, { message: "The name is soft-deleted at the registry and nobody can re-register it for 365 days.", okLabel: t.release, danger: true });
    if (!ok) return;
    try {
      await api("POST", "/api/me/domains/release", { fqdn });
      toast.success(fqdn + " released");
      await reload();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t.register}</CardTitle>
          <CardDescription>Availability is checked first; points are charged on confirmation.{balance !== null ? ` Balance: ${balance} pts.` : ""}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={register} className="grid items-end gap-3.5 sm:grid-cols-[1fr_190px_100px_auto]">
            <Field label={t.nameField} htmlFor="regLabel" hint="a–z 0-9 hyphen; 1–63 chars">
              <Input id="regLabel" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="myname" autoComplete="off" spellCheck={false} />
            </Field>
            <Field label={t.suffixLabel} htmlFor="regSuffix">
              <Select value={suffix} onValueChange={setSuffix}>
                <SelectTrigger id="regSuffix" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {suffixes.map((s) => (
                    <SelectItem key={s.etld} value={s.etld}>{s.etld}{s.price1 !== null ? ` — ${s.price1} pts/yr` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t.yearsLabel} htmlFor="regYears">
              <Input id="regYears" type="number" min={1} max={10} value={years} onChange={(e) => setYears(e.target.value)} />
            </Field>
            <Field label={t.holderLabel} htmlFor="regHolder">
              <Select value={holderId} onValueChange={setHolderId}>
                <SelectTrigger id="regHolder" className="w-full"><SelectValue placeholder={holders.length === 0 ? "create a holder first" : "pick holder"} /></SelectTrigger>
                <SelectContent>
                  {holders.map((h) => (
                    <SelectItem key={h.id} value={h.id}>{h.label + " <" + h.email + ">"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Button type="submit" variant="brand" disabled={busy} className="sm:mb-[1px]">{busy ? t.loading : t.register}</Button>
          </form>
          {banner && (
            <div role="status" className={"mt-3.5 rounded-md px-4 py-2.5 text-sm font-medium [overflow-wrap:anywhere] " + (banner.kind === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
              {banner.text}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.myDomains}</CardTitle>
          <CardDescription>Renew in 1–36 month steps; released names enter a 365-day registry-wide cooldown.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>fqdn</TableHead>
                <TableHead>{t.status}</TableHead>
                <TableHead>{t.expires}</TableHead>
                <TableHead className="w-px" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {domains.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">{t.empty}</TableCell></TableRow>
              ) : (
                domains.map((d) => (
                  <TableRow key={d.fqdn}>
                    <TableCell className="font-mono text-xs">{d.fqdn}</TableCell>
                    <TableCell><StatusBadge status={d.status} /></TableCell>
                    <TableCell>{fmtDate(d.expiresAt)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => renew(d.fqdn)}>{t.renew}</Button>
                        <Button size="sm" variant="outline" className="text-destructive" onClick={() => release(d.fqdn)}>{t.release}</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
