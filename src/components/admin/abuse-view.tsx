"use client";

/** AbuseView — abuse reports with hashed reporter IPs; append handling notes. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge, fmtDateTime } from "@/components/status";
import { useDialogs } from "@/components/dialog-host";
import { api, errText } from "@/lib/api-client";

type AbuseRow = { id: string; ticket?: string | null; fqdn: string; categories?: string[] | null; status: string; handlingNote?: string | null; createdAt: number };

export function AbuseView() {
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>time</TableHead>
              <TableHead>ticket</TableHead>
              <TableHead>fqdn</TableHead>
              <TableHead>categories</TableHead>
              <TableHead>status</TableHead>
              <TableHead>note</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="py-8 text-center text-muted-foreground">no reports — quiet is good</TableCell></TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{fmtDateTime(r.createdAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{r.ticket ?? r.id}</TableCell>
                  <TableCell className="font-mono text-xs">{r.fqdn}</TableCell>
                  <TableCell>{(r.categories ?? []).join(",")}</TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="max-w-48 truncate text-xs">{r.handlingNote ?? ""}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button size="sm" variant="outline" onClick={() => note(r)}>note</Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <Button variant="ghost" onClick={load}>Refresh</Button>
      </CardContent>
    </Card>
  );
}
