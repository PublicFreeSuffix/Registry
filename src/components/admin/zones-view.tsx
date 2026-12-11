"use client";

/** ZonesView — zone sync states + reconverge. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errText } from "@/lib/api-client";

type ZoneRow = { fqdn: string; syncStatus: string; suspended: boolean; dnssec: boolean };

export function ZonesView() {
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
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>fqdn</TableHead>
              <TableHead>sync</TableHead>
              <TableHead>suspended</TableHead>
              <TableHead>dnssec</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">no zones provisioned yet</TableCell></TableRow>
            ) : (
              rows.map((z) => (
                <TableRow key={z.fqdn}>
                  <TableCell className="font-mono text-xs">{z.fqdn}</TableCell>
                  <TableCell>{z.syncStatus}</TableCell>
                  <TableCell>{z.suspended ? "yes" : "no"}</TableCell>
                  <TableCell>{z.dnssec ? "yes" : "no"}</TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <Button size="sm" variant="outline" onClick={() => reconverge(z.fqdn)}>reconverge</Button>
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
