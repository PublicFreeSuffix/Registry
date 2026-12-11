"use client";

/** AdminConsole — ten-section admin surface over the /api/admin JSON API. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TableWrap, Table, THead, TBody, TR, TH, TD, EmptyRow } from "@/components/ui/table";
import { SegmentedTabs } from "@/components/ui/tabs";
import { useDialogs } from "@/components/dialog-host";
import { api, errText } from "@/lib/api-client";

export interface AdminSeed {
  user: { email: string; role: string };
}

type UserRow = { id: string; email: string; displayName: string; role: string; status: string; createdAt: number };
type DomainRow = { fqdn: string; userId: string; status: string; expiresAt: number | null };
type ZoneRow = { fqdn: string; syncStatus: string; suspended: boolean; dnssec: boolean };
type OrderRow = { createdAt: number; fqdn: string; kind: string; status: string; pointsDelta: number; idempotencyKey: string };
type HolderRow = { userId: string; label: string; firstName: string; lastName: string; email: string; country: string; createdAt: number };
type InviteRow = { id: string; code: string; usesLeft: number; maxUses: number; status: string; expiresAt: number | null };
type AbuseRow = { id: string; ticket?: string | null; fqdn: string; categories?: string[] | null; status: string; handlingNote?: string | null; createdAt: number };
type AuditRow = { createdAt: number; actorId?: string | null; action: string; targetType: string; targetId: string; diff?: string | null };
type SuffixRow = { etld: string; enabled: boolean; minLabelLength: number; maxLabelLength: number };

const SECTIONS = ["users", "domains", "zones", "orders", "holders", "invites", "abuse", "audit", "suffixes", "settings"] as const;
type Section = (typeof SECTIONS)[number];

function StatusBadge({ status }: { status: string }) {
  if (status === "active" || status === "completed") return <Badge variant="ok">{status}</Badge>;
  if (["banned", "suspended", "expired", "failed", "released"].includes(status)) return <Badge variant="bad">{status}</Badge>;
  return <Badge variant="muted">{status}</Badge>;
}
function fmtDate(ms: number | null | undefined) {
  return ms ? new Date(ms).toISOString().slice(0, 10) : "—";
}
function fmtDateTime(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

export function AdminConsole({ seed }: { seed: AdminSeed }) {
  const [tab, setTab] = React.useState<Section>("users");
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-5">
          <b className="block truncate font-mono text-sm font-medium">{seed.user.email}</b>
          <span className="text-xs text-muted-foreground">{seed.user.role} · admin console</span>
        </CardContent>
      </Card>
      <SegmentedTabs tabs={SECTIONS.map((s) => ({ key: s, label: s }))} value={tab} onChange={(k) => setTab(k as Section)} />
      {tab === "users" && <UsersSection />}
      {tab === "domains" && <DomainsSection />}
      {tab === "zones" && <ZonesSection />}
      {tab === "orders" && <OrdersSection />}
      {tab === "holders" && <HoldersSection />}
      {tab === "invites" && <InvitesSection />}
      {tab === "abuse" && <AbuseSection />}
      {tab === "audit" && <AuditSection />}
      {tab === "suffixes" && <SuffixesSection />}
      {tab === "settings" && <SettingsSection />}
    </div>
  );
}

/* --------------------------------- users --------------------------------- */

function UsersSection() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<UserRow[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("");

  async function load() {
    try {
      const q = new URLSearchParams();
      if (query.trim()) q.set("query", query.trim());
      if (status) q.set("status", status);
      const r = await api<{ users: UserRow[] }>("GET", "/api/admin/users" + (q.toString() ? `?${q}` : ""));
      setRows(r.users);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function banToggle(u: UserRow) {
    if (u.status === "banned") {
      const ok = await dlg.confirm(`Unban ${u.email}?`, { message: "Domains suspended by the ban cascade stay suspended until individually resumed.", okLabel: "Unban" });
      if (!ok) return;
      try {
        await api("POST", `/api/admin/users/${u.id}/unban`, { confirm: true });
        await load();
      } catch (e) {
        toast.error(errText(e));
      }
      return;
    }
    const reason = await dlg.prompt(`Ban ${u.email}?`, { message: "All domains owned by this user will be suspended at the registry.", placeholder: "ban reason", okLabel: "Ban user" });
    if (!reason) return;
    try {
      const r = await api<{ domainCount: number }>("POST", `/api/admin/users/${u.id}/ban`, { reason, note: "admin console" });
      toast.success(`banned · ${r.domainCount} domain(s) cascaded`);
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function adjustPoints(u: UserRow) {
    const delta = await dlg.prompt("Points adjustment — " + u.email, { message: "Delta can be negative.", placeholder: "+100 / -50", type: "number" });
    if (delta === null || !Number(delta)) return;
    const reason = await dlg.prompt("Reason (audit-logged)", { placeholder: "goodwill / correction / penalty / promotion", value: "correction" });
    if (!reason) return;
    try {
      const r = await api<{ balance: number }>("POST", "/api/admin/points/adjust", { userId: u.id, delta: Number(delta), reason, confirm: true });
      await dlg.alert("Adjusted", "new balance: " + r.balance);
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Users</CardTitle>
        <CardDescription>Ban cascades to all domains owned by the user (suspension at the registry). Points adjustments are audit-logged.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <Field label="Search" htmlFor="userQuery" className="w-64"><Input id="userQuery" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="email / name" /></Field>
          <Field label="Status" htmlFor="userStatus" className="w-40">
            <select id="userStatus" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
              <option value="">any</option><option>active</option><option>banned</option><option>deleted</option>
            </select>
          </Field>
          <Button type="submit" variant="brand">Search</Button>
        </form>
        <TableWrap>
          <Table>
            <THead><tr><TH>email</TH><TH>name</TH><TH>role</TH><TH>status</TH><TH>created</TH><TH /></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={6}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={6}>no users match</EmptyRow>
              ) : (
                rows.map((u) => (
                  <TR key={u.id}>
                    <TD className="font-mono text-xs">{u.email}</TD>
                    <TD>{u.displayName}</TD>
                    <TD>{u.role}</TD>
                    <TD><StatusBadge status={u.status} /></TD>
                    <TD>{fmtDate(u.createdAt)}</TD>
                    <TD>
                      <div className="flex gap-1.5">
                        <Button size="sm" variant={u.status === "banned" ? "default" : "destructive"} onClick={() => banToggle(u)}>{u.status === "banned" ? "unban" : "ban"}</Button>
                        <Button size="sm" variant="ghost" onClick={() => adjustPoints(u)}>points</Button>
                      </div>
                    </TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
      </CardContent>
    </Card>
  );
}

/* -------------------------------- domains -------------------------------- */

function DomainsSection() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<DomainRow[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [opFqdn, setOpFqdn] = React.useState("");
  const [opMonths, setOpMonths] = React.useState("12");
  const [opBanner, setOpBanner] = React.useState<string | null>(null);

  async function load() {
    try {
      const q = new URLSearchParams();
      if (query.trim()) q.set("query", query.trim());
      if (status) q.set("status", status);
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
    <>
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
              <select id="domStatus" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
                <option value="">any</option><option>active</option><option>banned</option><option>expired</option><option>suspended</option><option>released</option>
              </select>
            </Field>
            <Button type="submit" variant="brand">Search</Button>
          </form>
          <TableWrap>
            <Table>
              <THead><tr><TH>fqdn</TH><TH>owner</TH><TH>status</TH><TH>expires</TH></tr></THead>
              <TBody>
                {rows === null ? (
                  <EmptyRow cols={4}>…</EmptyRow>
                ) : rows.length === 0 ? (
                  <EmptyRow cols={4}>no domains match</EmptyRow>
                ) : (
                  rows.map((d) => (
                    <TR key={d.fqdn}>
                      <TD className="font-mono text-xs">{d.fqdn}</TD>
                      <TD className="font-mono text-xs">{d.userId}</TD>
                      <TD><StatusBadge status={d.status} /></TD>
                      <TD>{fmtDate(d.expiresAt)}</TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableWrap>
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
            <Button onClick={() => op(async () => {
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
            <Button onClick={() => op(async () => {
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
          {opBanner && <div className="rounded-xl bg-[rgba(52,199,89,.16)] px-4 py-2.5 text-sm font-medium text-[var(--success)]" role="status">{opBanner}</div>}
        </CardContent>
      </Card>
    </>
  );
}

/* --------------------------------- zones --------------------------------- */

function ZonesSection() {
  const [rows, setRows] = React.useState<ZoneRow[] | null>(null);
  async function load() {
    try {
      const r = await api<{ zones: ZoneRow[] }>("GET", "/api/admin/zones");
      setRows(r.zones);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function reconverge(fqdn: string) {
    try {
      const r = await api<{ applied: number }>("POST", `/api/admin/zones/${encodeURIComponent(fqdn)}/reconverge`);
      toast.success(`applied ${r.applied}`);
    } catch (e) {
      toast.error(errText(e));
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>DNS zones</CardTitle>
        <CardDescription>Reconverge re-applies the portal-authoritative record set to the registry zone.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <TableWrap>
          <Table>
            <THead><tr><TH>fqdn</TH><TH>sync</TH><TH>suspended</TH><TH>dnssec</TH><TH /></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={5}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={5}>no zones provisioned yet</EmptyRow>
              ) : (
                rows.map((z) => (
                  <TR key={z.fqdn}>
                    <TD className="font-mono text-xs">{z.fqdn}</TD>
                    <TD>{z.syncStatus}</TD>
                    <TD>{z.suspended ? "yes" : "no"}</TD>
                    <TD>{z.dnssec ? "yes" : "no"}</TD>
                    <TD><Button size="sm" onClick={() => reconverge(z.fqdn)}>reconverge</Button></TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
        <Button variant="ghost" onClick={load}>Refresh</Button>
      </CardContent>
    </Card>
  );
}

/* --------------------------------- orders --------------------------------- */

function OrdersSection() {
  const [rows, setRows] = React.useState<OrderRow[] | null>(null);
  const [kind, setKind] = React.useState("");
  const [status, setStatus] = React.useState("");
  async function load() {
    try {
      const q = new URLSearchParams();
      if (kind) q.set("kind", kind);
      if (status) q.set("status", status);
      const r = await api<{ orders: OrderRow[] }>("GET", "/api/admin/orders" + (q.toString() ? `?${q}` : ""));
      setRows(r.orders);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Orders</CardTitle>
        <CardDescription>Idempotency keys guarantee one charge per intent — retries never double-bill.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Kind" htmlFor="ordKind" className="w-44">
            <select id="ordKind" value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
              <option value="">any</option><option>register</option><option>renew</option><option>release</option>
            </select>
          </Field>
          <Field label="Status" htmlFor="ordStatus" className="w-44">
            <select id="ordStatus" value={status} onChange={(e) => setStatus(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
              <option value="">any</option><option>created</option><option>points_locked</option><option>completed</option><option>failed</option><option>refunded</option>
            </select>
          </Field>
          <Button variant="brand" onClick={load}>Filter</Button>
        </div>
        <TableWrap>
          <Table>
            <THead><tr><TH>time</TH><TH>fqdn</TH><TH>kind</TH><TH>status</TH><TH>points</TH><TH>idempotency key</TH></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={6}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={6}>no orders match</EmptyRow>
              ) : (
                rows.map((o, i) => (
                  <TR key={i}>
                    <TD>{fmtDateTime(o.createdAt)}</TD>
                    <TD className="font-mono text-xs">{o.fqdn}</TD>
                    <TD>{o.kind}</TD>
                    <TD>{o.status}</TD>
                    <TD>{o.pointsDelta}</TD>
                    <TD className="font-mono text-xs">{o.idempotencyKey}</TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
      </CardContent>
    </Card>
  );
}

/* -------------------------------- holders -------------------------------- */

function HoldersSection() {
  const [rows, setRows] = React.useState<HolderRow[] | null>(null);
  const [userId, setUserId] = React.useState("");
  async function load() {
    try {
      const uid = userId.trim();
      const r = await api<{ holders: HolderRow[] }>("GET", "/api/admin/holders" + (uid ? `?userId=${encodeURIComponent(uid)}` : ""));
      setRows(r.holders);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <Card>
      <CardHeader><CardTitle>Holders (global)</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="userId filter" htmlFor="hUserId" className="w-72"><Input id="hUserId" value={userId} onChange={(e) => setUserId(e.target.value)} /></Field>
          <Button variant="brand" onClick={load}>Load</Button>
        </div>
        <TableWrap>
          <Table>
            <THead><tr><TH>owner</TH><TH>label</TH><TH>name</TH><TH>email</TH><TH>country</TH><TH>created</TH></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={6}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={6}>no holders found</EmptyRow>
              ) : (
                rows.map((h, i) => (
                  <TR key={i}>
                    <TD className="font-mono text-xs">{h.userId}</TD>
                    <TD>{h.label}</TD>
                    <TD>{h.firstName} {h.lastName}</TD>
                    <TD>{h.email}</TD>
                    <TD>{h.country}</TD>
                    <TD>{fmtDate(h.createdAt)}</TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
      </CardContent>
    </Card>
  );
}

/* -------------------------------- invites -------------------------------- */

function InvitesSection() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<InviteRow[] | null>(null);
  const [count, setCount] = React.useState("5");
  const [maxUses, setMaxUses] = React.useState("1");
  async function load() {
    try {
      const r = await api<{ invites: InviteRow[] }>("GET", "/api/admin/invites");
      setRows(r.invites);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function generate() {
    try {
      const r = await api<{ invites: { code: string }[] }>("POST", "/api/admin/invites", { count: Number(count), maxUses: Number(maxUses) });
      await dlg.alert("Invites generated", r.invites.map((i) => i.code).join("\n"));
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }
  async function toggle(i: InviteRow) {
    try {
      await api("POST", `/api/admin/invites/${i.id}/disabled`, { disabled: i.status !== "disabled" });
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Invites</CardTitle>
        <CardDescription>New accounts require a valid invite code at first sign-up.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Count" htmlFor="invCount" className="w-28"><Input id="invCount" type="number" min={1} max={50} value={count} onChange={(e) => setCount(e.target.value)} /></Field>
          <Field label="Max uses" htmlFor="invMax" className="w-28"><Input id="invMax" type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} /></Field>
          <Button variant="brand" onClick={generate}>Generate</Button>
        </div>
        <TableWrap>
          <Table>
            <THead><tr><TH>code</TH><TH>uses left</TH><TH>max</TH><TH>status</TH><TH>expires</TH><TH /></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={6}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={6}>no invites yet</EmptyRow>
              ) : (
                rows.map((i) => (
                  <TR key={i.id}>
                    <TD className="font-mono text-xs">{i.code}</TD>
                    <TD>{i.usesLeft}</TD>
                    <TD>{i.maxUses}</TD>
                    <TD>{i.status}</TD>
                    <TD>{fmtDate(i.expiresAt)}</TD>
                    <TD><Button size="sm" onClick={() => toggle(i)}>{i.status === "disabled" ? "enable" : "disable"}</Button></TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
      </CardContent>
    </Card>
  );
}

/* --------------------------------- abuse --------------------------------- */

function AbuseSection() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<AbuseRow[] | null>(null);
  async function load() {
    try {
      const r = await api<{ reports: AbuseRow[] }>("GET", "/api/admin/abuse");
      setRows(r.reports);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function note(r: AbuseRow) {
    const n = await dlg.prompt("Handling note — " + (r.ticket ?? r.id), { value: r.handlingNote ?? "" });
    if (n === null) return;
    try {
      await api("POST", `/api/admin/abuse/${r.id}/note`, { note: n });
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Abuse reports</CardTitle>
        <CardDescription>Reporter IPs are stored hashed. Notes are appended to the ticket.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <TableWrap>
          <Table>
            <THead><tr><TH>time</TH><TH>ticket</TH><TH>fqdn</TH><TH>categories</TH><TH>status</TH><TH>note</TH><TH /></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={7}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={7}>no reports — quiet is good</EmptyRow>
              ) : (
                rows.map((r) => (
                  <TR key={r.id}>
                    <TD>{fmtDateTime(r.createdAt)}</TD>
                    <TD className="font-mono text-xs">{r.ticket ?? r.id}</TD>
                    <TD className="font-mono text-xs">{r.fqdn}</TD>
                    <TD>{(r.categories ?? []).join(",")}</TD>
                    <TD>{r.status}</TD>
                    <TD>{r.handlingNote ?? ""}</TD>
                    <TD><Button size="sm" onClick={() => note(r)}>note</Button></TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
        <Button variant="ghost" onClick={load}>Refresh</Button>
      </CardContent>
    </Card>
  );
}

/* --------------------------------- audit --------------------------------- */

function AuditSection() {
  const [rows, setRows] = React.useState<AuditRow[]>([]);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  async function load(reset = false) {
    try {
      const q = cursor && !reset ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const r = await api<{ items: AuditRow[]; nextCursor: string | null }>("GET", "/api/admin/audit" + q);
      setRows((prev) => (reset ? r.items : [...prev, ...r.items]));
      setCursor(r.nextCursor);
      setLoaded(true);
    } catch (e) {
      toast.error(errText(e));
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Audit log</CardTitle>
        <CardDescription>Append-only. Every admin mutation and points movement lands here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <TableWrap>
          <Table>
            <THead><tr><TH>time</TH><TH>actor</TH><TH>action</TH><TH>target</TH><TH>diff</TH></tr></THead>
            <TBody>
              {rows.length === 0 ? (
                <EmptyRow cols={5}>{loaded ? "no audit entries yet" : "…"}</EmptyRow>
              ) : (
                rows.map((i, k) => (
                  <TR key={k}>
                    <TD>{fmtDateTime(i.createdAt)}</TD>
                    <TD className="font-mono text-xs">{i.actorId ?? "system"}</TD>
                    <TD>{i.action}</TD>
                    <TD className="font-mono text-xs">{i.targetType}:{i.targetId}</TD>
                    <TD className="font-mono text-xs">{i.diff ?? ""}</TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>
        <div className="flex gap-2.5">
          <Button onClick={() => load(true)}>Load latest</Button>
          {cursor && <Button variant="ghost" onClick={() => load()}>Load more</Button>}
        </div>
      </CardContent>
    </Card>
  );
}

/* -------------------------------- suffixes -------------------------------- */

function SuffixesSection() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<SuffixRow[] | null>(null);
  const [etld, setEtld] = React.useState("");
  const [tiers, setTiers] = React.useState("");
  const [cap, setCap] = React.useState("");
  const [banner, setBanner] = React.useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [rsvLabel, setRsvLabel] = React.useState("");
  const [rsvEtld, setRsvEtld] = React.useState("");
  const [rsvReason, setRsvReason] = React.useState("");

  async function load() {
    try {
      const r = await api<{ suffixes: SuffixRow[] }>("GET", "/api/public/suffixes");
      setRows(r.suffixes);
    } catch (e) {
      toast.error(errText(e));
      setRows([]);
    }
  }
  React.useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function savePricing() {
    setBanner(null);
    const e = etld.trim();
    if (!e) return toast.error("etld required");
    const raw = tiers.trim();
    let body: Record<string, unknown> = {};
    if (raw) {
      try {
        body.priceTiers = JSON.parse(raw);
      } catch {
        setBanner({ kind: "err", text: 'price tiers must be valid JSON, e.g. [{"years":1,"price":100}]' });
        return;
      }
      if (!Array.isArray(body.priceTiers)) {
        setBanner({ kind: "err", text: "tiers must be an array of {years, price}" });
        return;
      }
    }
    if (cap.trim() !== "") body.perUserCap = Number(cap);
    try {
      await api("POST", `/api/admin/suffixes/${encodeURIComponent(e)}/pricing`, body);
      setBanner({ kind: "ok", text: `pricing saved for .${e}` });
    } catch (err) {
      setBanner({ kind: "err", text: errText(err) });
    }
  }

  async function toggle(on: boolean) {
    const e = etld.trim();
    if (!e) return toast.error("etld required");
    try {
      await api("POST", `/api/admin/suffixes/${encodeURIComponent(e)}/enabled`, { enabled: on });
      toast.success((on ? "enabled " : "disabled ") + "." + e);
      await load();
    } catch (err) {
      toast.error(errText(err));
    }
  }

  async function addReserved() {
    const label = rsvLabel.trim();
    if (!label) return toast.error("label required");
    try {
      await api("POST", "/api/admin/reserved-labels", { label, etld: rsvEtld.trim() || null, reason: rsvReason.trim() || "admin console" });
      toast.success("reserved " + label);
      setBanner({ kind: "ok", text: "reserved label added" });
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function removeReserved() {
    const label = rsvLabel.trim();
    if (!label) return toast.error("label required");
    try {
      await api("POST", "/api/admin/reserved-labels/remove", { label, etld: rsvEtld.trim() || null });
      toast.success("reservation removed");
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function toggleRow(s: SuffixRow) {
    try {
      await api("POST", `/api/admin/suffixes/${encodeURIComponent(s.etld)}/enabled`, { enabled: !s.enabled });
      await load();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Suffixes</CardTitle>
        <CardDescription>The portal is price-authoritative: tier prices here override registry pricing.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <TableWrap>
          <Table>
            <THead><tr><TH>etld</TH><TH>enabled</TH><TH>label length</TH><TH /></tr></THead>
            <TBody>
              {rows === null ? (
                <EmptyRow cols={4}>…</EmptyRow>
              ) : rows.length === 0 ? (
                <EmptyRow cols={4}>no suffixes — run setup or sync the catalog</EmptyRow>
              ) : (
                rows.map((s) => (
                  <TR key={s.etld}>
                    <TD><code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">.{s.etld}</code></TD>
                    <TD>{s.enabled ? <Badge variant="ok">open</Badge> : <Badge variant="bad">closed</Badge>}</TD>
                    <TD>{s.minLabelLength}–{s.maxLabelLength}</TD>
                    <TD><Button size="sm" variant={s.enabled ? "destructive" : "default"} onClick={() => toggleRow(s)}>{s.enabled ? "disable" : "enable"}</Button></TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>

        <h3 className="text-[15px] font-semibold">Pricing / caps {etld.trim() ? <>for <code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">.{etld.trim()}</code></> : ""}</h3>
        <div className="grid items-end gap-3.5 sm:grid-cols-[1fr_1.4fr_150px_auto_auto_auto]">
          <Field label="etld" htmlFor="sfxEtld"><Input id="sfxEtld" value={etld} onChange={(e) => setEtld(e.target.value)} className="font-mono" spellCheck={false} /></Field>
          <Field label="Price tiers (JSON)" htmlFor="sfxTiers"><Textarea id="sfxTiers" rows={2} value={tiers} onChange={(e) => setTiers(e.target.value)} placeholder={'[{"years":1,"price":100}]'} className="font-mono text-[13px]" /></Field>
          <Field label="Per-user cap" htmlFor="sfxCap"><Input id="sfxCap" type="number" min={0} value={cap} onChange={(e) => setCap(e.target.value)} placeholder="unlimited" /></Field>
          <Button variant="brand" onClick={savePricing}>Save pricing</Button>
          <Button onClick={() => toggle(true)}>Enable</Button>
          <Button variant="destructive" onClick={() => toggle(false)}>Disable</Button>
        </div>
        {banner && <div role="status" className={"rounded-xl px-4 py-2.5 text-sm font-medium [overflow-wrap:anywhere] " + (banner.kind === "ok" ? "bg-[rgba(52,199,89,.16)] text-[var(--success)]" : "bg-[rgba(255,59,48,.12)] text-destructive")}>{banner.text}</div>}

        <h3 className="pt-1 text-[15px] font-semibold">Reserved labels</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void addReserved();
          }}
          className="grid items-end gap-3.5 sm:grid-cols-[1fr_1fr_1.4fr_auto_auto]"
        >
          <Field label="Label" htmlFor="rsvLabel"><Input id="rsvLabel" value={rsvLabel} onChange={(e) => setRsvLabel(e.target.value)} className="font-mono" spellCheck={false} /></Field>
          <Field label="etld" htmlFor="rsvEtld" hint="empty = global"><Input id="rsvEtld" value={rsvEtld} onChange={(e) => setRsvEtld(e.target.value)} className="font-mono" spellCheck={false} /></Field>
          <Field label="Reason" htmlFor="rsvReason"><Input id="rsvReason" value={rsvReason} onChange={(e) => setRsvReason(e.target.value)} /></Field>
          <Button type="submit" variant="brand">Add</Button>
          <Button variant="destructive" onClick={removeReserved}>Remove</Button>
        </form>
        <p className="text-[13px] text-muted-foreground">Reserved labels are enforced at registration time.</p>
      </CardContent>
    </Card>
  );
}

/* -------------------------------- settings -------------------------------- */

function SettingsSection() {
  const [form, setForm] = React.useState({ brandName: "", brandCopyright: "", contactEmail: "", abuseEmail: "", forumUrl: "", telegramUrl: "" });
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  async function saveBrand() {
    setBusy(true);
    try {
      await api("POST", "/api/setup/step", { step: "brand", brandName: form.brandName || undefined, brandCopyright: form.brandCopyright || undefined });
      await api("POST", "/api/setup/step", { step: "contact", contactEmail: form.contactEmail || undefined });
      await api("POST", "/api/setup/step", { step: "abuse", abuseEmail: form.abuseEmail || undefined });
      toast.success("saved ✓");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }
  async function saveLinks() {
    setBusy(true);
    try {
      await api("POST", "/api/setup/step", { step: "telegram", forumUrl: form.forumUrl, telegramUrl: form.telegramUrl });
      toast.success("saved ✓");
    } catch (e) {
      toast.error(errText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
        <CardDescription>Wizard content re-edit. Secrets live in environment secrets — never here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="brandName" htmlFor="setName"><Input id="setName" value={form.brandName} onChange={set("brandName")} /></Field>
          <Field label="brandCopyright" htmlFor="setCopyright"><Input id="setCopyright" value={form.brandCopyright} onChange={set("brandCopyright")} /></Field>
          <Field label="contactEmail" htmlFor="setContact"><Input id="setContact" type="email" autoComplete="email" value={form.contactEmail} onChange={set("contactEmail")} /></Field>
          <Field label="abuseEmail" htmlFor="setAbuse"><Input id="setAbuse" type="email" autoComplete="email" value={form.abuseEmail} onChange={set("abuseEmail")} /></Field>
        </div>
        <Button variant="brand" disabled={busy} onClick={saveBrand}>Save brand/contact step</Button>
        <h3 className="text-[15px] font-semibold">Links</h3>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="forumUrl" htmlFor="setForum"><Input id="setForum" type="url" value={form.forumUrl} onChange={set("forumUrl")} placeholder="https://forum.example.com" /></Field>
          <Field label="telegramUrl" htmlFor="setTelegram"><Input id="setTelegram" type="url" value={form.telegramUrl} onChange={set("telegramUrl")} placeholder="https://t.me/example" /></Field>
        </div>
        <Button variant="brand" disabled={busy} onClick={saveLinks}>Save links step</Button>
      </CardContent>
    </Card>
  );
}
