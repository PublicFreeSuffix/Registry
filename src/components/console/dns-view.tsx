"use client";

/**
 * DnsView — portal-authoritative records for one owned zone: add/enable/
 * disable/delete, bulk actions, BIND-lite import, DNSSEC toggle, zone export.
 */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { useDialogs } from "@/components/dialog-host";
import { api, errText } from "@/lib/api-client";
import type { Dict } from "@/lib/i18n";

export interface DnsViewProps {
  t: Dict;
}

type DomainRow = { fqdn: string; status: string; expiresAt: number | null };
type RecordRow = { id: string; type: string; name: string; content: string; ttl: number; disabled: boolean };

const REC_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "SRV", "CAA", "PTR", "NS"];
const REC_HINTS: Record<string, string> = {
  A: "203.0.113.10",
  AAAA: "2001:db8::1",
  CNAME: "target.example.net",
  MX: "10 mail.example.net",
  TXT: '"v=spf1 include:example.net"',
  SRV: "priority weight port target",
  CAA: '0 issue "letsencrypt.org"',
  PTR: "host.example.net",
  NS: "ns1.example.net",
};

export function DnsView({ t }: DnsViewProps) {
  const dlg = useDialogs();
  const [domains, setDomains] = React.useState<DomainRow[]>([]);
  const [fqdn, setFqdn] = React.useState("");
  const [records, setRecords] = React.useState<RecordRow[] | null>(null);
  const [zoneMeta, setZoneMeta] = React.useState<string>("");
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [recType, setRecType] = React.useState("A");
  const [recName, setRecName] = React.useState("");
  const [recContent, setRecContent] = React.useState("");
  const [recTtl, setRecTtl] = React.useState("3600");
  const [bindText, setBindText] = React.useState("");
  const [bindMode, setBindMode] = React.useState("merge");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    api<{ items: DomainRow[] }>("GET", "/api/me/domains?limit=100")
      .then(async (r) => {
        const live = r.items.filter((x) => x.status !== "released");
        setDomains(live);
        if (live.length > 0) {
          setFqdn((prev) => prev || live[0]!.fqdn);
        }
      })
      .catch((e) => toast.error(errText(e)));
  }, []);

  const load = React.useCallback(async (target?: string) => {
    const fq = target ?? fqdn;
    if (!fq) return;
    setBusy(true);
    try {
      const [r, meta] = await Promise.all([
        api<{ records: RecordRow[] }>("GET", `/api/me/domains/${encodeURIComponent(fq)}/records`),
        api<{ syncStatus: string; suspended: boolean; dnssec?: boolean }>("GET", `/api/me/domains/${encodeURIComponent(fq)}/zone-status`),
      ]);
      setRecords(r.records);
      setZoneMeta(`zone: ${meta.syncStatus}${meta.suspended ? " · suspended" : ""}${meta.dnssec ? " · dnssec" : ""}`);
      setSelected(new Set());
    } catch (e) {
      toast.error(errText(e));
      setRecords([]);
    } finally {
      setBusy(false);
    }
  }, [fqdn]);

  React.useEffect(() => {
    if (fqdn) void load(fqdn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fqdn]);

  async function addRecord(e: React.FormEvent) {
    e.preventDefault();
    if (!recName.trim()) return toast.error("record name required");
    if (!recContent.trim()) return toast.error("record content required");
    const ttl = Number(recTtl);
    if (!ttl || ttl < 60) return toast.error("ttl must be ≥ 60 seconds");
    try {
      await api("POST", `/api/me/domains/${encodeURIComponent(fqdn)}/records`, { type: recType, name: recName.trim(), content: recContent.trim(), ttl });
      toast.success("record added");
      setRecName("");
      setRecContent("");
      await load();
    } catch (err) {
      toast.error(errText(err));
    }
  }

  async function toggleRecord(r: RecordRow) {
    try {
      await api("PATCH", `/api/me/domains/${encodeURIComponent(fqdn)}/records/${r.id}`, { disabled: !r.disabled });
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function deleteRecord(r: RecordRow) {
    const ok = await dlg.confirm("Delete record?", { message: `${r.type} ${r.name} — applied to the zone on the next converge.`, okLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api("DELETE", `/api/me/domains/${encodeURIComponent(fqdn)}/records/${r.id}`);
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function bulk(action: "enable" | "disable" | "delete") {
    const ids = Array.from(selected);
    if (ids.length === 0) return toast.error("select records first");
    if (action === "delete") {
      const ok = await dlg.confirm(`Delete ${ids.length} record(s)?`, { message: "Deleted records are removed from the zone.", okLabel: "Delete", danger: true });
      if (!ok) return;
    }
    try {
      await api("POST", `/api/me/domains/${encodeURIComponent(fqdn)}/records/bulk`, { action, ids });
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function applyBind() {
    if (!bindText.trim()) return toast.error("paste BIND-lite lines first");
    try {
      const r = await api<{ applied: number; errors?: { line: number; message: string }[] }>("POST", `/api/me/domains/${encodeURIComponent(fqdn)}/records/apply`, { mode: bindMode, bindLite: bindText });
      if (r.errors && r.errors.length > 0) {
        await dlg.alert("Import finished with errors", r.errors.map((e) => `line ${e.line}: ${e.message}`).join("\n"));
      } else {
        await dlg.alert("Import applied", `${r.applied} record(s) applied.`);
      }
      setBindText("");
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function setDnssec(on: boolean) {
    try {
      await api("POST", `/api/me/domains/${encodeURIComponent(fqdn)}/dnssec`, { enabled: on });
      toast.success("dnssec " + (on ? "enabled" : "disabled"));
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  const selectCls = "w-full";

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.dns}</CardTitle>
        <CardDescription>Portal-authoritative records — changes converge to the registry zone.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t.myDomains} htmlFor="dnsDomain" className="w-72">
            <Select value={fqdn} onValueChange={setFqdn}>
              <SelectTrigger id="dnsDomain" className={selectCls}><SelectValue placeholder={domains.length === 0 ? "no owned domains" : "pick domain"} /></SelectTrigger>
              <SelectContent>
                {domains.map((d) => <SelectItem key={d.fqdn} value={d.fqdn}>{d.fqdn}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Button variant="outline" onClick={() => load()} disabled={busy || !fqdn}>Load</Button>
          {fqdn && (
            <Button variant="ghost" onClick={() => { location.href = `/api/me/domains/${encodeURIComponent(fqdn)}/records/export`; }}>{t.exportZone}</Button>
          )}
          {zoneMeta && <span className="pb-2.5 text-[13px] text-muted-foreground">{zoneMeta}</span>}
        </div>

        {records && (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>type</TableHead>
                  <TableHead>name</TableHead>
                  <TableHead>content</TableHead>
                  <TableHead>ttl</TableHead>
                  <TableHead>state</TableHead>
                  <TableHead className="w-px" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {records.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">{t.empty}</TableCell></TableRow>
                ) : (
                  records.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Checkbox
                          aria-label={`select ${r.type} ${r.name}`}
                          checked={selected.has(r.id)}
                          onCheckedChange={(v) => { const next = new Set(selected); if (v) next.add(r.id); else next.delete(r.id); setSelected(next); }}
                        />
                      </TableCell>
                      <TableCell className="font-mono text-xs">{r.type}</TableCell>
                      <TableCell className="font-mono text-xs">{r.name}</TableCell>
                      <TableCell className="font-mono text-xs [overflow-wrap:anywhere]">{r.content}</TableCell>
                      <TableCell>{r.ttl}</TableCell>
                      <TableCell>{r.disabled ? <Badge variant="muted">disabled</Badge> : <Badge variant="ok">active</Badge>}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => toggleRecord(r)}>{r.disabled ? "enable" : "disable"}</Button>
                          <Button size="sm" variant="outline" className="text-destructive" onClick={() => deleteRecord(r)}>delete</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={selected.size === 0} onClick={() => bulk("enable")}>Enable selected</Button>
              <Button size="sm" variant="outline" disabled={selected.size === 0} onClick={() => bulk("disable")}>Disable selected</Button>
              <Button size="sm" variant="outline" className="text-destructive" disabled={selected.size === 0} onClick={() => bulk("delete")}>Delete selected</Button>
            </div>
          </>
        )}

        <div className="space-y-3.5 border-t pt-4">
          <h3 className="text-[15px] font-semibold">{t.addRecord}</h3>
          <form onSubmit={addRecord} className="grid items-end gap-3.5 sm:grid-cols-[110px_1fr_1.6fr_120px_auto]">
            <Field label="Type" htmlFor="recType">
              <Select value={recType} onValueChange={setRecType}>
                <SelectTrigger id="recType" className={selectCls}><SelectValue /></SelectTrigger>
                <SelectContent>{REC_TYPES.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Name" htmlFor="recName">
              <Input id="recName" value={recName} onChange={(e) => setRecName(e.target.value)} placeholder="www or @" />
            </Field>
            <Field label="Content" htmlFor="recContent">
              <Input id="recContent" value={recContent} onChange={(e) => setRecContent(e.target.value)} placeholder={REC_HINTS[recType] ?? "content"} />
            </Field>
            <Field label="TTL" htmlFor="recTtl" hint="seconds">
              <Input id="recTtl" type="number" min={60} step={60} value={recTtl} onChange={(e) => setRecTtl(e.target.value)} />
            </Field>
            <Button type="submit" variant="brand" className="sm:mb-[1px]">{t.add}</Button>
          </form>
        </div>

        <div className="space-y-3.5 border-t pt-4">
          <h3 className="text-[15px] font-semibold">{t.batchImport}</h3>
          <Field label="BIND-lite" htmlFor="bindText">
            <Textarea id="bindText" rows={4} value={bindText} onChange={(e) => setBindText(e.target.value)} placeholder={"www 600 IN A 1.2.3.4\n@ MX 10 mail.example.net"} className="font-mono text-[13px]" />
          </Field>
          <div className="flex flex-wrap items-end gap-2.5">
            <Field label="Mode" htmlFor="bindMode" className="w-40">
              <Select value={bindMode} onValueChange={setBindMode}>
                <SelectTrigger id="bindMode" className={selectCls}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="merge">merge</SelectItem>
                  <SelectItem value="replace">replace</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Button variant="brand" onClick={applyBind}>Import &amp; apply</Button>
            <Button variant="outline" onClick={() => setDnssec(true)}>DNSSEC on</Button>
            <Button variant="outline" onClick={() => setDnssec(false)}>DNSSEC off</Button>
            <Button variant="ghost" onClick={async () => { await load(); toast.success("zone status refreshed"); }}>Refresh zone status</Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
