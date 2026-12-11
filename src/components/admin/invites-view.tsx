"use client";

/** InvitesView — batch-generate invite codes, enable/disable. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDialogs } from "@/components/dialog-host";
import { StatusBadge, fmtDate } from "@/components/status";
import { api, errText } from "@/lib/api-client";

type InviteRow = { id: string; code: string; usesLeft: number; maxUses: number; status: string; expiresAt: number | null };

export function InvitesView() {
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>code</TableHead>
              <TableHead>uses left</TableHead>
              <TableHead>max</TableHead>
              <TableHead>status</TableHead>
              <TableHead>expires</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">no invites yet</TableCell></TableRow>
            ) : (
              rows.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="font-mono text-xs">{i.code}</TableCell>
                  <TableCell>{i.usesLeft}</TableCell>
                  <TableCell>{i.maxUses}</TableCell>
                  <TableCell><StatusBadge status={i.status === "disabled" ? "disabled" : "active"} /></TableCell>
                  <TableCell>{fmtDate(i.expiresAt)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button size="sm" variant="outline" onClick={() => toggle(i)}>{i.status === "disabled" ? "enable" : "disable"}</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
