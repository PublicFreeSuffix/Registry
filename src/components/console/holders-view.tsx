"use client";

/**
 * HoldersView — WHOIS contact profiles CRUD (label/first/last/email/country/
 * city/address, default flag). Holders attached to domains cannot be deleted.
 */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDialogs } from "@/components/dialog-host";
import { api, errText } from "@/lib/api-client";
import type { Dict } from "@/lib/i18n";

type Holder = { id: string; label: string; firstName: string; lastName: string; email: string; country: string; city: string; address1?: string | null; isDefault?: boolean };

const EMPTY = { label: "", firstName: "", lastName: "", email: "", country: "", city: "", address1: "" };

export function HoldersView({ t }: { t: Dict }) {
  const dlg = useDialogs();
  const [holders, setHolders] = React.useState<Holder[]>([]);
  const [form, setForm] = React.useState(EMPTY);
  const [editId, setEditId] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const reload = React.useCallback(async () => {
    const hl = await api<{ holders: Holder[] }>("GET", "/api/me/holders");
    setHolders(hl.holders);
  }, []);

  React.useEffect(() => {
    reload().catch((e) => toast.error(errText(e)));
  }, [reload]);

  function edit(h: Holder) {
    setEditId(h.id);
    setForm({ label: h.label, firstName: h.firstName, lastName: h.lastName, email: h.email, country: h.country, city: h.city, address1: h.address1 ?? "" });
    document.getElementById("holder-form")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  function reset() {
    setEditId(null);
    setForm(EMPTY);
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
      await reload();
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
      await reload();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  async function remove(h: Holder) {
    const ok = await dlg.confirm(`Delete holder ${h.label}?`, { message: "Holders attached to domains cannot be deleted.", okLabel: "Delete", danger: true });
    if (!ok) return;
    try {
      await api("DELETE", `/api/me/holders/${h.id}`);
      await reload();
    } catch (e) {
      toast.error(errText(e));
    }
  }

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((prev) => ({ ...prev, [k]: e.target.value }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.holders}</CardTitle>
        <CardDescription>WHOIS contact profiles attached to your domains. Keep data accurate — verification reminders go to the holder mailbox.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>label</TableHead>
              <TableHead>name</TableHead>
              <TableHead>email</TableHead>
              <TableHead>country</TableHead>
              <TableHead>default</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {holders.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{t.empty}</TableCell></TableRow>
            ) : (
              holders.map((h) => (
                <TableRow key={h.id}>
                  <TableCell className="font-medium">{h.label}</TableCell>
                  <TableCell>{h.firstName} {h.lastName}</TableCell>
                  <TableCell>{h.email}</TableCell>
                  <TableCell>{h.country}</TableCell>
                  <TableCell>{h.isDefault ? "✓" : ""}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => edit(h)}>edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => setDefault(h)}>set default</Button>
                      <Button size="sm" variant="outline" className="text-destructive" onClick={() => remove(h)}>delete</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        <div id="holder-form" className="space-y-3.5 border-t pt-4">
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
