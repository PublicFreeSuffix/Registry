"use client";

/** OrdersView — points orders with kind/status filters (idempotency keys). */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge, fmtDateTime } from "@/components/status";
import { api, errText } from "@/lib/api-client";

type OrderRow = { createdAt: number; fqdn: string; kind: string; status: string; pointsDelta: number; idempotencyKey: string };

export function OrdersView() {
  const [rows, setRows] = React.useState<OrderRow[] | null>(null);
  const [kind, setKind] = React.useState("all");
  const [status, setStatus] = React.useState("all");

  async function load() {
    try {
      const q = new URLSearchParams();
      if (kind && kind !== "all") q.set("kind", kind);
      if (status && status !== "all") q.set("status", status);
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
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger id="ordKind" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">any</SelectItem>
                <SelectItem value="register">register</SelectItem>
                <SelectItem value="renew">renew</SelectItem>
                <SelectItem value="release">release</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Status" htmlFor="ordStatus" className="w-44">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger id="ordStatus" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">any</SelectItem>
                <SelectItem value="created">created</SelectItem>
                <SelectItem value="points_locked">points_locked</SelectItem>
                <SelectItem value="completed">completed</SelectItem>
                <SelectItem value="failed">failed</SelectItem>
                <SelectItem value="refunded">refunded</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Button variant="brand" onClick={load}>Filter</Button>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>time</TableHead>
              <TableHead>fqdn</TableHead>
              <TableHead>kind</TableHead>
              <TableHead>status</TableHead>
              <TableHead>points</TableHead>
              <TableHead>idempotency key</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">no orders match</TableCell></TableRow>
            ) : (
              rows.map((o, i) => (
                <TableRow key={i}>
                  <TableCell>{fmtDateTime(o.createdAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{o.fqdn}</TableCell>
                  <TableCell>{o.kind}</TableCell>
                  <TableCell><StatusBadge status={o.status} /></TableCell>
                  <TableCell>{o.pointsDelta}</TableCell>
                  <TableCell className="font-mono text-xs">{o.idempotencyKey}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
