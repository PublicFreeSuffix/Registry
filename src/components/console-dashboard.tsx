"use client";

/**
 * ConsoleDashboard — the self-service console (domains / DNS / holders /
 * transfers / account) as React client islands over the same JSON API.
 * Dialogs/toasts come from the shared DialogHost + sonner; all server data
 * is fetched through the envelope client — no user data in HTML strings.
 */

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
import type { Dict } from "@/lib/i18n";

export interface ConsoleSeed {
  user: { email: string; role: string; status: string };
  balance: number;
  suffixes: { etld: string; price1: number | null }[];
  providers: string[];
  isAdmin: boolean;
  t: Dict;
}

type DomainRow = { fqdn: string; status: string; expiresAt: number | null };
type Holder = { id: string; label: string; firstName: string; lastName: string; email: string; country: string; city: string; address1?: string | null; isDefault?: boolean };
type RecordRow = { id: string; type: string; name: string; content: string; ttl: number; disabled: boolean };
type SessionRow = { id: string; createdAt: number; lastSeen: number; expiresAt: number };
type Binding = { id: string; provider: string; emailAtProvider: string; createdAt: number };
type PointsRow = { createdAt: number; delta: number; reason: string; ref?: string | null };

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

const TAB_KEYS = ["domains", "dns", "holders", "transfers", "account"] as const;
type TabKey = (typeof TAB_KEYS)[number];

function StatusBadge({ status }: { status: string }) {
  if (status === "active") return <Badge variant="ok">{status}</Badge>;
  if (["banned", "suspended", "expired"].includes(status)) return <Badge variant="bad">{status}</Badge>;
  return <Badge variant="muted">{status}</Badge>;
}

function fmtDate(ms: number | null | undefined) {
  return ms ? new Date(ms).toISOString().slice(0, 10) : "—";
}
function fmtDateTime(ms: number) {
  return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
}

export function ConsoleDashboard({ seed }: { seed: ConsoleSeed }) {
  const { t } = seed;
  const dlg = useDialogs();
  const [tab, setTab] = React.useState<TabKey>("domains");

  React.useEffect(() => {
    const hash = window.location.hash.slice(1) as TabKey;
    if ((TAB_KEYS as readonly string[]).includes(hash)) setTab(hash);
  }, []);
  const [balance, setBalance] = React.useState(seed.balance);
  const [domains, setDomains] = React.useState<DomainRow[]>([]);
  const [holders, setHolders] = React.useState<Holder[]>([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    (async () => {
      try {
        const me = await api<{ balance: number }>("GET", "/api/me");
        setBalance(me.balance);
        const dl = await api<{ items: DomainRow[] }>("GET", "/api/me/domains?limit=100");
        setDomains(dl.items);
        const hl = await api<{ holders: Holder[] }>("GET", "/api/me/holders");
        setHolders(hl.holders);
      } catch (e) {
        toast.error(errText(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const liveDomains = domains.filter((x) => x.status !== "released");

  const tabs = [
    { key: "domains", label: t.myDomains },
    { key: "dns", label: t.dns },
    { key: "holders", label: t.holders },
    { key: "transfers", label: t.transfers },
    { key: "account", label: t.account },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="pt-5"><b className="block text-[22px] font-bold tracking-tight">{balance}</b><span className="text-xs text-muted-foreground">{t.points} {t.balance}</span></CardContent></Card>
        <Card><CardContent className="pt-5"><b className="block text-[22px] font-bold tracking-tight">{loading ? "…" : liveDomains.length}</b><span className="text-xs text-muted-foreground">{t.myDomains}</span></CardContent></Card>
        <Card><CardContent className="pt-5"><b className="block truncate font-mono text-sm font-medium">{seed.user.email}</b><span className="text-xs text-muted-foreground">{seed.user.role}</span></CardContent></Card>
      </div>

      <SegmentedTabs tabs={tabs} value={tab} onChange={(k) => setTab(k as TabKey)} />

      {tab === "domains" && <DomainsTab t={t} domains={domains} holders={holders} suffixes={seed.suffixes} setDomains={setDomains} setBalance={setBalance} onNavigate={setTab} />}
      {tab === "dns" && <DnsTab t={t} domains={liveDomains} />}
      {tab === "holders" && <HoldersTab t={t} holders={holders} setHolders={setHolders} />}
      {tab === "transfers" && <TransfersTab t={t} domains={liveDomains} holders={holders} />}
      {tab === "account" && <AccountTab t={t} providers={seed.providers} />}
    </div>
  );
}

/* ------------------------------ domains ------------------------------ */

function DomainsTab({ t, domains, holders, suffixes, setDomains, setBalance, onNavigate }: {
  t: Dict;
  domains: DomainRow[];
  holders: Holder[];
  suffixes: { etld: string; price1: number | null }[];
  setDomains: React.Dispatch<React.SetStateAction<DomainRow[]>>;
  setBalance: React.Dispatch<React.SetStateAction<number>>;
  onNavigate: (k: TabKey) => void;
}) {
  const dlg = useDialogs();
  const [label, setLabel] = React.useState("");
  const [suffix, setSuffix] = React.useState(suffixes[0]?.etld ?? "");
  const [years, setYears] = React.useState("1");
  const [holderId, setHolderId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [banner, setBanner] = React.useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);

  React.useEffect(() => {
    if (holders.length > 0 && !holderId) setHolderId(holders.find((h) => h.isDefault)?.id ?? holders[0]!.id);
  }, [holders, holderId]);

  async function reloadDomains() {
    const dl = await api<{ items: DomainRow[] }>("GET", "/api/me/domains?limit=100");
    setDomains(dl.items);
    const me = await api<{ balance: number }>("GET", "/api/me");
    setBalance(me.balance);
  }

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
      setBanner({ kind: "err", text: "create a holder profile first (Holders tab)" });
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
      await reloadDomains();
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
      await reloadDomains();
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
      await reloadDomains();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t.register}</CardTitle>
          <CardDescription>Availability is checked first; points are charged on confirmation.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={register} className="grid items-end gap-3.5 sm:grid-cols-[1fr_170px_110px_1fr_auto]">
            <Field label={t.nameField} htmlFor="regLabel" hint="a–z 0-9 hyphen; 1–63 chars">
              <Input id="regLabel" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="myname" autoComplete="off" spellCheck={false} />
            </Field>
            <Field label={t.suffixLabel} htmlFor="regSuffix">
              <select id="regSuffix" value={suffix} onChange={(e) => setSuffix(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
                {suffixes.map((s) => (
                  <option key={s.etld} value={s.etld}>{s.etld}{s.price1 !== null ? ` — ${s.price1} pts/yr` : ""}</option>
                ))}
              </select>
            </Field>
            <Field label={t.yearsLabel} htmlFor="regYears">
              <Input id="regYears" type="number" min={1} max={10} value={years} onChange={(e) => setYears(e.target.value)} />
            </Field>
            <Field label={t.holderLabel} htmlFor="regHolder">
              <select id="regHolder" value={holderId} onChange={(e) => setHolderId(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
                {holders.length === 0 ? <option value="">create a holder first</option> : holders.map((h) => <option key={h.id} value={h.id}>{h.label + " <" + h.email + ">"}</option>)}
              </select>
            </Field>
            <Button type="submit" variant="brand" disabled={busy}>{busy ? t.loading : t.register}</Button>
          </form>
          {banner && <div role="status" className={"mt-3.5 rounded-xl px-4 py-2.5 text-sm font-medium [overflow-wrap:anywhere] " + (banner.kind === "ok" ? "bg-[rgba(52,199,89,.16)] text-[var(--success)]" : banner.kind === "err" ? "bg-[rgba(255,59,48,.12)] text-destructive" : "bg-[rgba(0,113,227,.12)] text-brand")}>{banner.text}</div>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.myDomains}</CardTitle>
          <CardDescription>Renew in 1–36 month steps; released names enter a 365-day registry-wide cooldown.</CardDescription>
        </CardHeader>
        <CardContent>
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH>fqdn</TH><TH>{t.status}</TH><TH>{t.expires}</TH><TH />
                </tr>
              </THead>
              <TBody>
                {domains.length === 0 ? (
                  <EmptyRow cols={4}>{t.empty}</EmptyRow>
                ) : (
                  domains.map((d) => (
                    <TR key={d.fqdn}>
                      <TD className="font-mono text-xs">{d.fqdn}</TD>
                      <TD><StatusBadge status={d.status} /></TD>
                      <TD>{fmtDate(d.expiresAt)}</TD>
                      <TD>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button size="sm" onClick={() => renew(d.fqdn)}>{t.renew}</Button>
                          <Button size="sm" variant="destructive" onClick={() => release(d.fqdn)}>{t.release}</Button>
                          <Button size="sm" variant="ghost" onClick={() => onNavigate("transfers")}>{t.transfers}</Button>
                          <Button size="sm" variant="ghost" onClick={() => onNavigate("dns")}>DNS</Button>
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
    </>
  );
}

/* -------------------------------- dns -------------------------------- */

function DnsTab({ t, domains }: { t: Dict; domains: DomainRow[] }) {
  const dlg = useDialogs();
  const [fqdn, setFqdn] = React.useState(domains[0]?.fqdn ?? "");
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

  async function load(target?: string) {
    const fq = target ?? fqdn;
    if (!fq) return;
    setBusy(true);
    try {
      const r = await api<{ records: RecordRow[] }>("GET", `/api/me/domains/${encodeURIComponent(fq)}/records`);
      setRecords(r.records);
      const meta = await api<{ syncStatus: string; suspended: boolean; dnssec?: boolean }>("GET", `/api/me/domains/${encodeURIComponent(fq)}/zone-status`);
      setZoneMeta(`zone: ${meta.syncStatus}${meta.suspended ? " · suspended" : ""}${meta.dnssec ? " · dnssec" : ""}`);
      setSelected(new Set());
    } catch (e) {
      toast.error(errText(e));
      setRecords([]);
    } finally {
      setBusy(false);
    }
  }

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

  const cols = 7;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.dns}</CardTitle>
        <CardDescription>Portal-authoritative records — changes converge to the registry zone.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t.myDomains} htmlFor="dnsDomain" className="w-64">
            <select id="dnsDomain" value={fqdn} onChange={(e) => { setFqdn(e.target.value); setRecords(null); }} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 font-mono text-sm focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
              {domains.length === 0 ? <option value="">—</option> : domains.map((d) => <option key={d.fqdn} value={d.fqdn}>{d.fqdn}</option>)}
            </select>
          </Field>
          <Button onClick={() => load()} disabled={busy || !fqdn}>Load</Button>
          {fqdn && (
            <Button variant="ghost" onClick={() => { location.href = `/api/me/domains/${encodeURIComponent(fqdn)}/records/export`; }}>{t.exportZone}</Button>
          )}
          {zoneMeta && <span className="pb-2.5 text-[13px] text-muted-foreground">{zoneMeta}</span>}
        </div>

        {records && (
          <>
            <TableWrap>
              <Table>
                <THead>
                  <tr><TH className="w-8" /><TH>type</TH><TH>name</TH><TH>content</TH><TH>ttl</TH><TH>state</TH><TH /></tr>
                </THead>
                <TBody>
                  {records.length === 0 ? (
                    <EmptyRow cols={cols}>{t.empty}</EmptyRow>
                  ) : (
                    records.map((r) => (
                      <TR key={r.id}>
                        <TD><input type="checkbox" className="size-4 accent-[var(--brand)]" aria-label={`select ${r.type} ${r.name}`} checked={selected.has(r.id)} onChange={(e) => { const next = new Set(selected); if (e.target.checked) next.add(r.id); else next.delete(r.id); setSelected(next); }} /></TD>
                        <TD className="font-mono text-xs">{r.type}</TD>
                        <TD className="font-mono text-xs">{r.name}</TD>
                        <TD className="font-mono text-xs">{r.content}</TD>
                        <TD>{r.ttl}</TD>
                        <TD>{r.disabled ? <Badge variant="muted">disabled</Badge> : <Badge variant="ok">active</Badge>}</TD>
                        <TD>
                          <div className="flex gap-1.5">
                            <Button size="sm" onClick={() => toggleRecord(r)}>{r.disabled ? "enable" : "disable"}</Button>
                            <Button size="sm" variant="destructive" onClick={() => deleteRecord(r)}>delete</Button>
                          </div>
                        </TD>
                      </TR>
                    ))
                  )}
                </TBody>
              </Table>
            </TableWrap>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={selected.size === 0} onClick={() => bulk("enable")}>Enable selected</Button>
              <Button size="sm" disabled={selected.size === 0} onClick={() => bulk("disable")}>Disable selected</Button>
              <Button size="sm" variant="destructive" disabled={selected.size === 0} onClick={() => bulk("delete")}>Delete selected</Button>
            </div>
          </>
        )}

        <h3 className="pt-1 text-[15px] font-semibold">{t.addRecord}</h3>
        <form onSubmit={addRecord} className="grid items-end gap-3.5 sm:grid-cols-[110px_1fr_1.6fr_120px_auto]">
          <Field label="Type" htmlFor="recType">
            <select id="recType" value={recType} onChange={(e) => setRecType(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
              {Object.keys(REC_HINTS).map((k) => <option key={k}>{k}</option>)}
            </select>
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
          <Button type="submit" variant="brand">{t.add}</Button>
        </form>

        <h3 className="pt-1 text-[15px] font-semibold">{t.batchImport}</h3>
        <div className="grid gap-3.5">
          <Field label="BIND-lite" htmlFor="bindText">
            <Textarea id="bindText" rows={4} value={bindText} onChange={(e) => setBindText(e.target.value)} placeholder={"www 600 IN A 1.2.3.4\n@ MX 10 mail.example.net"} className="font-mono text-[13px]" />
          </Field>
          <div className="flex flex-wrap items-end gap-2.5">
            <Field label="Mode" htmlFor="bindMode" className="w-40">
              <select id="bindMode" value={bindMode} onChange={(e) => setBindMode(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
                <option value="merge">merge</option>
                <option value="replace">replace</option>
              </select>
            </Field>
            <Button variant="brand" onClick={applyBind}>Import &amp; apply</Button>
            <Button onClick={() => setDnssec(true)}>DNSSEC on</Button>
            <Button onClick={() => setDnssec(false)}>DNSSEC off</Button>
            <Button variant="ghost" onClick={async () => { await load(); toast.success("zone status refreshed"); }}>Refresh zone status</Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------ holders ------------------------------ */

const EMPTY_HOLDER = { label: "", firstName: "", lastName: "", email: "", country: "", city: "", address1: "" };

function HoldersTab({ t, holders, setHolders }: { t: Dict; holders: Holder[]; setHolders: React.Dispatch<React.SetStateAction<Holder[]>> }) {
  const dlg = useDialogs();
  const [form, setForm] = React.useState<typeof EMPTY_HOLDER>(EMPTY_HOLDER);
  const [editId, setEditId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  function edit(h: Holder) {
    setEditId(h.id);
    setForm({ label: h.label, firstName: h.firstName, lastName: h.lastName, email: h.email, country: h.country, city: h.city, address1: h.address1 ?? "" });
    document.getElementById("holder-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function reset() {
    setEditId(null);
    setForm(EMPTY_HOLDER);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form.label || !form.firstName || !form.lastName || !form.email || !form.country || !form.city) {
      toast.error("all fields except address are required");
      return;
    }
    setBusy(true);
    try {
      const body = { ...form, country: form.country.toUpperCase(), address1: form.address1 || undefined };
      if (editId) await api("PATCH", `/api/me/holders/${editId}`, body);
      else await api("POST", "/api/me/holders", body);
      toast.success(editId ? "holder updated" : "holder created");
      const hl = await api<{ holders: Holder[] }>("GET", "/api/me/holders");
      setHolders(hl.holders);
      reset();
    } catch (err) {
      toast.error(errText(err));
    } finally {
      setBusy(false);
    }
  }

  async function setDefault(h: Holder) {
    try {
      await api("POST", `/api/me/holders/${h.id}/default`);
      const hl = await api<{ holders: Holder[] }>("GET", "/api/me/holders");
      setHolders(hl.holders);
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function remove(h: Holder) {
    const ok = await dlg.confirm(`Delete holder ${h.label}?`, { message: "Holders attached to domains cannot be deleted.", okLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api("DELETE", `/api/me/holders/${h.id}`);
      const hl = await api<{ holders: Holder[] }>("GET", "/api/me/holders");
      setHolders(hl.holders);
    } catch (e) {
      toast.error(errText(e));
    }
  }

  const set = (k: keyof typeof EMPTY_HOLDER) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.holders}</CardTitle>
        <CardDescription>WHOIS contact profiles attached to your domains. Keep data accurate — verification reminders go to the holder mailbox.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <TableWrap>
          <Table>
            <THead><tr><TH>label</TH><TH>name</TH><TH>email</TH><TH>country</TH><TH>default</TH><TH /></tr></THead>
            <TBody>
              {holders.length === 0 ? (
                <EmptyRow cols={6}>{t.empty}</EmptyRow>
              ) : (
                holders.map((h) => (
                  <TR key={h.id}>
                    <TD className="font-medium">{h.label}</TD>
                    <TD>{h.firstName} {h.lastName}</TD>
                    <TD>{h.email}</TD>
                    <TD>{h.country}</TD>
                    <TD>{h.isDefault ? "✓" : ""}</TD>
                    <TD>
                      <div className="flex gap-1.5">
                        <Button size="sm" onClick={() => edit(h)}>edit</Button>
                        <Button size="sm" variant="ghost" onClick={() => setDefault(h)}>set default</Button>
                        <Button size="sm" variant="destructive" onClick={() => remove(h)}>delete</Button>
                      </div>
                    </TD>
                  </TR>
                ))
              )}
            </TBody>
          </Table>
        </TableWrap>

        <div id="holder-form">
          <h3 className="text-[15px] font-semibold">{editId ? `${t.editHolder}: ${form.label}` : t.newHolder}</h3>
          <form onSubmit={save} className="grid gap-3.5 sm:grid-cols-3">
            <Field label="Label" htmlFor="hLabel" hint="unique per account"><Input id="hLabel" value={form.label} onChange={set("label")} autoComplete="off" /></Field>
            <Field label="First name" htmlFor="hFirst"><Input id="hFirst" value={form.firstName} onChange={set("firstName")} autoComplete="given-name" /></Field>
            <Field label="Last name" htmlFor="hLast"><Input id="hLast" value={form.lastName} onChange={set("lastName")} autoComplete="family-name" /></Field>
            <Field label="Email" htmlFor="hEmail" hint="registry lifecycle mail goes here"><Input id="hEmail" type="email" value={form.email} onChange={set("email")} autoComplete="email" /></Field>
            <Field label="Country" htmlFor="hCountry" hint="ISO 3166"><Input id="hCountry" maxLength={2} value={form.country} onChange={set("country")} placeholder="US" className="uppercase" /></Field>
            <Field label="City" htmlFor="hCity"><Input id="hCity" value={form.city} onChange={set("city")} autoComplete="address-level2" /></Field>
            <Field label="Address" htmlFor="hAddr" className="sm:col-span-3"><Input id="hAddr" value={form.address1} onChange={set("address1")} autoComplete="street-address" /></Field>
            <div className="flex gap-2.5 sm:col-span-3">
              <Button type="submit" variant="brand" disabled={busy}>{t.save}</Button>
              {editId && <Button type="button" variant="ghost" onClick={reset}>{t.cancel}</Button>}
            </div>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}

/* ------------------------------ transfers ------------------------------ */

function TransfersTab({ t, domains, holders }: { t: Dict; domains: DomainRow[]; holders: Holder[] }) {
  const dlg = useDialogs();
  const [outFqdn, setOutFqdn] = React.useState(domains[0]?.fqdn ?? "");
  const [code, setCode] = React.useState<string | null>(null);
  const [inFqdn, setInFqdn] = React.useState("");
  const [inCode, setInCode] = React.useState("");
  const [inHolder, setInHolder] = React.useState(holders[0]?.id ?? "");

  React.useEffect(() => {
    if (holders.length > 0 && !inHolder) setInHolder(holders[0]!.id);
  }, [holders, inHolder]);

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

  async function confirmTransfer() {
    if (!inFqdn.trim() || !inCode.trim()) return toast.error("domain and code are required");
    if (!inHolder) return toast.error("create a holder profile first");
    try {
      await api("POST", "/api/me/transfers/confirm", { fqdn: inFqdn.trim(), code: inCode.trim(), holderId: inHolder });
      await dlg.alert("Transfer confirmed", `${inFqdn.trim()} is now yours.`);
      location.reload();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{t.transferOut}</CardTitle>
          <CardDescription>One-time code, shown once, valid 7 days. Transfers are free of points.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t.myDomains} htmlFor="txOut" className="w-72">
              <select id="txOut" value={outFqdn} onChange={(e) => { setOutFqdn(e.target.value); setCode(null); }} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 font-mono text-sm focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
                {domains.length === 0 ? <option value="">—</option> : domains.map((d) => <option key={d.fqdn} value={d.fqdn}>{d.fqdn}</option>)}
              </select>
            </Field>
            <Button variant="brand" onClick={generate}>Generate code</Button>
            <Button variant="ghost" onClick={cancel}>Cancel pending transfer</Button>
          </div>
          {code && (
            <div className="flex flex-wrap items-center gap-2.5 rounded-xl bg-[rgba(0,113,227,.12)] px-4 py-2.5 text-sm text-brand" role="status">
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
          <form onSubmit={(e) => { e.preventDefault(); void confirmTransfer(); }} className="grid items-end gap-3.5 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Field label="Domain" htmlFor="txInFqdn"><Input id="txInFqdn" value={inFqdn} onChange={(e) => setInFqdn(e.target.value)} placeholder="myname.etld" className="font-mono" spellCheck={false} /></Field>
            <Field label="Transfer code" htmlFor="txInCode"><Input id="txInCode" value={inCode} onChange={(e) => setInCode(e.target.value)} className="font-mono" spellCheck={false} /></Field>
            <Field label={t.holderLabel} htmlFor="txInHolder">
              <select id="txInHolder" value={inHolder} onChange={(e) => setInHolder(e.target.value)} className="h-10 w-full rounded-md border border-transparent bg-muted px-3 text-[15px] focus-visible:border-brand focus-visible:bg-card focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring">
                {holders.length === 0 ? <option value="">create a holder first</option> : holders.map((h) => <option key={h.id} value={h.id}>{h.label + " <" + h.email + ">"}</option>)}
              </select>
            </Field>
            <Button type="submit" variant="brand">Confirm</Button>
          </form>
        </CardContent>
      </Card>
    </>
  );
}

/* ------------------------------- account ------------------------------- */

function AccountTab({ t, providers }: { t: Dict; providers: string[] }) {
  const dlg = useDialogs();
  const [points, setPoints] = React.useState<PointsRow[]>([]);
  const [cursor, setCursor] = React.useState<string | null>(null);
  const [sessions, setSessions] = React.useState<SessionRow[]>([]);
  const [bindings, setBindings] = React.useState<Binding[]>([]);
  const [invites, setInvites] = React.useState<string>("");

  React.useEffect(() => {
    loadPoints(true);
    (async () => {
      try {
        const r = await api<{ sessions: SessionRow[] }>("GET", "/api/me/sessions");
        setSessions(r.sessions);
        const b = await api<{ bindings: Binding[] }>("GET", "/api/me/bindings");
        setBindings(b.bindings);
        const inv = await api<{ generated: number; used: number }>("GET", "/api/me/invites");
        setInvites(`invite codes generated: ${inv.generated} · signups via your codes: ${inv.used}`);
      } catch (e) {
        toast.error(errText(e));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadPoints(reset = false) {
    try {
      const q = cursor && !reset ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const r = await api<{ items: PointsRow[]; nextCursor: string | null }>("GET", "/api/me/points/history" + q);
      setPoints((prev) => (reset ? r.items : [...prev, ...r.items]));
      setCursor(r.nextCursor);
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function revokeSession(id: string) {
    try {
      await api("POST", `/api/me/sessions/${id}/revoke`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function revokeAll() {
    const ok = await dlg.confirm("Sign out everywhere?", { message: "All sessions on all devices are revoked — including this one.", okLabel: "Revoke all", danger: true });
    if (!ok) return;
    try {
      await api("POST", "/api/me/sessions/revoke-all");
      location.href = "/";
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function unlink(b: Binding) {
    const ok = await dlg.confirm(`Unlink ${b.provider}?`, { message: "Make sure another sign-in method remains linked — otherwise you could be locked out.", okLabel: "Unlink", danger: true });
    if (!ok) return;
    try {
      await api("POST", "/api/me/bindings/unlink", { bindingId: b.id });
      setBindings((prev) => prev.filter((x) => x.id !== b.id));
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function decommission() {
    const ok1 = await dlg.confirm("Decommission this account?", { message: "Data is anonymized and every session is revoked. This cannot be undone.", okLabel: "Continue", danger: true });
    if (!ok1) return;
    const ok2 = await dlg.confirm("Final confirmation", { message: "The account is anonymized permanently.", okLabel: "Decommission forever", danger: true });
    if (!ok2) return;
    try {
      await api("POST", "/api/me/decommission", { confirm: true });
      location.href = "/";
    } catch (e) {
      toast.error(errText(e));
    }
  }

  return (
    <>
      <Card>
        <CardHeader><CardTitle>{t.points} · {t.pointsHistory}</CardTitle></CardHeader>
        <CardContent>
          <TableWrap>
            <Table>
              <THead><tr><TH>time</TH><TH>delta</TH><TH>reason</TH><TH>ref</TH></tr></THead>
              <TBody>
                {points.length === 0 ? (
                  <EmptyRow cols={4}>{t.empty}</EmptyRow>
                ) : (
                  points.map((p, i) => (
                    <TR key={i}>
                      <TD>{fmtDateTime(p.createdAt)}</TD>
                      <TD className={p.delta > 0 ? "text-[var(--success)]" : p.delta < 0 ? "text-destructive" : ""}>{p.delta}</TD>
                      <TD>{p.reason}</TD>
                      <TD>{p.ref ?? ""}</TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableWrap>
          {cursor && <Button variant="ghost" onClick={() => loadPoints()}>Load more</Button>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t.invites}</CardTitle></CardHeader>
        <CardContent><p className="text-[13px] text-muted-foreground">{invites || "…"}</p></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t.sessions}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <TableWrap>
            <Table>
              <THead><tr><TH>created</TH><TH>last seen</TH><TH>expires</TH><TH /></tr></THead>
              <TBody>
                {sessions.length === 0 ? (
                  <EmptyRow cols={4}>{t.empty}</EmptyRow>
                ) : (
                  sessions.map((s) => (
                    <TR key={s.id}>
                      <TD>{fmtDateTime(s.createdAt)}</TD>
                      <TD>{fmtDateTime(s.lastSeen)}</TD>
                      <TD>{fmtDate(s.expiresAt)}</TD>
                      <TD><Button size="sm" variant="destructive" onClick={() => revokeSession(s.id)}>revoke</Button></TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableWrap>
          <Button variant="destructive" onClick={revokeAll}>Sign out everywhere</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t.linkedSignIn}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <TableWrap>
            <Table>
              <THead><tr><TH>provider</TH><TH>email at provider</TH><TH>linked at</TH><TH /></tr></THead>
              <TBody>
                {bindings.length === 0 ? (
                  <EmptyRow cols={4}>link a provider below</EmptyRow>
                ) : (
                  bindings.map((b) => (
                    <TR key={b.id}>
                      <TD>{b.provider}</TD>
                      <TD>{b.emailAtProvider}</TD>
                      <TD>{fmtDate(b.createdAt)}</TD>
                      <TD><Button size="sm" variant="destructive" onClick={() => unlink(b)}>unlink</Button></TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableWrap>
          <div className="flex flex-wrap gap-2.5">
            {providers.map((p) => (
              <Button key={p} onClick={() => { location.href = `/auth/${p}/link`; }}>Link {p}</Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">{t.dangerZone}</CardTitle>
          <CardDescription>Decommission anonymizes the account and revokes every session. Only possible while you hold zero domains. This cannot be undone.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" onClick={decommission}>Decommission account</Button>
        </CardContent>
      </Card>
    </>
  );
}
