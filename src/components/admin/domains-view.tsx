"use client";

/** AdminDomainsView — searchable domain list + manual registry operations. */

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

type DomainRow = { fqdn: string; userId: string; status: string; expiresAt: number | null };

export function AdminDomainsView() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<DomainRow[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [opFqdn, setOpFqdn] = React.useState("");
  const [opMonths, setOpMonths] = React.useState("12");
  const [opBanner, setOpBanner] = React.useState<string | null>(null);

  async function load() {
    try {
      const q = new URLSearchParams();
      if (query.trim()) q.set("query", query.trim());
      if (status && status !== "all") q.set("status", status);
      const r = await api<{ domains: DomainRow[] }>("GET", "/api/admin/domains" + (q.toString() ? `?${q}` : ""));
      setRows(r.domains);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function op(fn: () => Promise<string>) {
    try {
      setOpBanner(await fn());
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader><CardTitle>Domains</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load();
            }}
            className="flex flex-wrap items-end gap-3"
          >
            <Field label="Search" htmlFor="domQuery" className="w-64"><Input id="domQuery" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="fqdn" className="font-mono" spellCheck={false} /></Field>
            <Field label="Status" htmlFor="domStatus" className="w-44">
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger id="domStatus" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">any</SelectItem>
                  <SelectItem value="active">active</SelectItem>
                  <SelectItem value="banned">banned</SelectItem>
                  <SelectItem value="expired">expired</SelectItem>
                  <SelectItem value="suspended">suspended</SelectItem>
                  <SelectItem value="released">released</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Button type="submit" variant="brand">Search</Button>
          </form>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>fqdn</TableHead>
                <TableHead>owner</TableHead>
                <TableHead>status</TableHead>
                <TableHead>expires</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows === null ? (
                <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
              ) : rows.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">no domains match</TableCell></TableRow>
              ) : (
                rows.map((d) => (
                  <TableRow key={d.fqdn}>
                    <TableCell className="font-mono text-xs">{d.fqdn}</TableCell>
                    <TableCell className="font-mono text-xs">{d.userId}</TableCell>
                    <TableCell><StatusBadge status={d.status} /></TableCell>
                    <TableCell>{fmtDate(d.expiresAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle>Manual operations</CardTitle>
          <CardDescription>Direct registry-level operations. Release and suspend are irreversible or disruptive — confirm dialogs are shown.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="fqdn" htmlFor="opFqdn" className="w-72"><Input id="opFqdn" value={opFqdn} onChange={(e) => setOpFqdn(e.target.value)} placeholder="myname.etld" className="font-mono" spellCheck={false} /></Field>
            <Field label="Months" htmlFor="opMonths" className="w-28"><Input id="opMonths" type="number" min={1} max={36} value={opMonths} onChange={(e) => setOpMonths(e.target.value)} /></Field>
            <Button variant="outline" onClick={() => op(async () => {
              const fqdn = opFqdn.trim();
              if (!fqdn) throw { code: "bad_request", message: "fqdn required" };
              const m = Math.floor(Number(opMonths));
              if (!m || m < 1 || m > 36) throw { code: "bad_request", message: "months must be 1–36" };
              const r = await api<{ expiresAt: number }>("POST", "/api/admin/domains/renew", { fqdn, months: m });
              return "renewed until " + new Date(r.expiresAt).toISOString().slice(0, 10);
            })}>Renew</Button>
            <Button variant="destructive" onClick={() => op(async () => {
              const fqdn = opFqdn.trim();
              if (!fqdn) throw { code: "bad_request", message: "fqdn required" };
              const ok = await dlg.confirm(`Release ${fqdn}?`, { message: "Soft-deleted at the registry; 365-day cooldown for everyone. Irreversible.", okLabel: "Release", danger: true });
              if (!ok) throw { code: "cancelled", message: "" };
              await api("POST", "/api/admin/domains/release", { fqdn });
              return fqdn + " released";
            })}>Release</Button>
            <Button variant="outline" onClick={() => op(async () => {
              const fqdn = opFqdn.trim();
              if (!fqdn) throw { code: "bad_request", message: "fqdn required" };
              const reason = await dlg.prompt(`Suspend ${fqdn}?`, { message: "Delegation stops at the registry.", placeholder: "suspension reason", value: "policy violation" });
              if (!reason) throw { code: "cancelled", message: "" };
              await api("POST", "/api/admin/domains/suspend", { fqdn, suspended: true, reason });
              return fqdn + " suspended";
            })}>Suspend</Button>
            <Button variant="ghost" onClick={() => op(async () => {
              const fqdn = opFqdn.trim();
              if (!fqdn) throw { code: "bad_request", message: "fqdn required" };
              await api("POST", "/api/admin/domains/suspend", { fqdn, suspended: false, reason: "restored" });
              return fqdn + " resumed";
            })}>Resume</Button>
          </div>
          {opBanner && <div className="rounded-md bg-success/10 px-4 py-2.5 text-sm font-medium text-success" role="status">{opBanner}</div>}
        </CardContent>
      </Card>
    </div>
  );
}
