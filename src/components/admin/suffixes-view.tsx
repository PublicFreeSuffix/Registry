"use client";

/** SuffixesView — suffix catalog, per-suffix pricing/caps, reserved labels. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errText } from "@/lib/api-client";

type SuffixRow = { etld: string; enabled: boolean; minLabelLength: number; maxLabelLength: number };

export function SuffixesView() {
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
    const body: Record<string, unknown> = {};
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>etld</TableHead>
              <TableHead>enabled</TableHead>
              <TableHead>label length</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">no suffixes — run setup or sync the catalog</TableCell></TableRow>
            ) : (
              rows.map((s) => (
                <TableRow key={s.etld}>
                  <TableCell><code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">.{s.etld}</code></TableCell>
                  <TableCell>{s.enabled ? <Badge variant="ok">open</Badge> : <Badge variant="bad">closed</Badge>}</TableCell>
                  <TableCell>{s.minLabelLength}–{s.maxLabelLength}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button size="sm" variant="outline" className={s.enabled ? "text-destructive" : ""} onClick={() => toggleRow(s)}>{s.enabled ? "disable" : "enable"}</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div className="space-y-3.5 border-t pt-4">
          <h3 className="text-[15px] font-semibold">Pricing / caps {etld.trim() ? <>for <code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">.{etld.trim()}</code></> : ""}</h3>
          <div className="grid items-end gap-3.5 sm:grid-cols-[1fr_1.4fr_150px_auto_auto_auto]">
            <Field label="etld" htmlFor="sfxEtld"><Input id="sfxEtld" value={etld} onChange={(e) => setEtld(e.target.value)} className="font-mono" spellCheck={false} /></Field>
            <Field label="Price tiers (JSON)" htmlFor="sfxTiers"><Textarea id="sfxTiers" rows={2} value={tiers} onChange={(e) => setTiers(e.target.value)} placeholder={'[{"years":1,"price":100}]'} className="font-mono text-[13px]" /></Field>
            <Field label="Per-user cap" htmlFor="sfxCap"><Input id="sfxCap" type="number" min={0} value={cap} onChange={(e) => setCap(e.target.value)} placeholder="unlimited" /></Field>
            <Button variant="brand" onClick={savePricing}>Save pricing</Button>
            <Button variant="outline" onClick={() => toggle(true)}>Enable</Button>
            <Button variant="destructive" onClick={() => toggle(false)}>Disable</Button>
          </div>
          {banner && (
            <div role="status" className={"rounded-md px-4 py-2.5 text-sm font-medium [overflow-wrap:anywhere] " + (banner.kind === "ok" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
              {banner.text}
            </div>
          )}
        </div>

        <div className="space-y-3.5 border-t pt-4">
          <h3 className="text-[15px] font-semibold">Reserved labels</h3>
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
        </div>
      </CardContent>
    </Card>
  );
}
