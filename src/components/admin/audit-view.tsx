"use client";

/** AuditView — append-only audit log with cursor pagination. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDateTime } from "@/components/status";
import { api, errText } from "@/lib/api-client";

type AuditRow = { createdAt: number; actorId?: string | null; action: string; targetType: string; targetId: string; diff?: string | null };

export function AuditView() {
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
  React.useEffect(() => {
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Audit log</CardTitle>
        <CardDescription>Append-only. Every admin mutation and points movement lands here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>time</TableHead>
              <TableHead>actor</TableHead>
              <TableHead>action</TableHead>
              <TableHead>target</TableHead>
              <TableHead>diff</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">{loaded ? "no audit entries yet" : "…"}</TableCell></TableRow>
            ) : (
              rows.map((i, k) => (
                <TableRow key={k}>
                  <TableCell>{fmtDateTime(i.createdAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{i.actorId ?? "system"}</TableCell>
                  <TableCell>{i.action}</TableCell>
                  <TableCell className="font-mono text-xs">{i.targetType}:{i.targetId}</TableCell>
                  <TableCell className="font-mono text-xs [overflow-wrap:anywhere]">{i.diff ?? ""}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        <div className="flex gap-2.5">
          <Button variant="outline" onClick={() => load(true)}>Load latest</Button>
          {cursor && <Button variant="ghost" onClick={() => load()}>Load more</Button>}
        </div>
      </CardContent>
    </Card>
  );
}
