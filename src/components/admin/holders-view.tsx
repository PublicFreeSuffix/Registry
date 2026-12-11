"use client";

/** AdminHoldersView — global holder directory with a userId filter. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate } from "@/components/status";
import { api, errText } from "@/lib/api-client";

type HolderRow = { userId: string; label: string; firstName: string; lastName: string; email: string; country: string; createdAt: number };

export function AdminHoldersView() {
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
          <Field label="userId filter" htmlFor="hUserId" className="w-80"><Input id="hUserId" value={userId} onChange={(e) => setUserId(e.target.value)} className="font-mono" /></Field>
          <Button variant="brand" onClick={load}>Load</Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>owner</TableHead>
              <TableHead>label</TableHead>
              <TableHead>name</TableHead>
              <TableHead>email</TableHead>
              <TableHead>country</TableHead>
              <TableHead>created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">no holders found</TableCell></TableRow>
            ) : (
              rows.map((h, i) => (
                <TableRow key={i}>
                  <TableCell className="font-mono text-xs">{h.userId}</TableCell>
                  <TableCell>{h.label}</TableCell>
                  <TableCell>{h.firstName} {h.lastName}</TableCell>
                  <TableCell>{h.email}</TableCell>
                  <TableCell>{h.country}</TableCell>
                  <TableCell>{fmtDate(h.createdAt)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
