"use client";

/** UsersView — search / ban (domain cascade) / points adjustments. */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDialogs } from "@/components/dialog-host";
import { StatusBadge, fmtDate } from "@/components/status";
import { api, errText } from "@/lib/api-client";

type UserRow = { id: string; email: string; displayName: string; role: string; status: string; createdAt: number };

export function UsersView() {
  const dlg = useDialogs();
  const [rows, setRows] = React.useState<UserRow[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("all");

  async function load() {
    try {
      const q = new URLSearchParams();
      if (query.trim()) q.set("query", query.trim());
      if (status && status !== "all") q.set("status", status);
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
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger id="userStatus" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">any</SelectItem>
                <SelectItem value="active">active</SelectItem>
                <SelectItem value="banned">banned</SelectItem>
                <SelectItem value="deleted">deleted</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Button type="submit" variant="brand">Search</Button>
        </form>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>email</TableHead>
              <TableHead>name</TableHead>
              <TableHead>role</TableHead>
              <TableHead>status</TableHead>
              <TableHead>created</TableHead>
              <TableHead className="w-px" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">…</TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">no users match</TableCell></TableRow>
            ) : (
              rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-mono text-xs">{u.email}</TableCell>
                  <TableCell>{u.displayName}</TableCell>
                  <TableCell>{u.role}</TableCell>
                  <TableCell><StatusBadge status={u.status} /></TableCell>
                  <TableCell>{fmtDate(u.createdAt)}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1.5">
                      <Button size="sm" variant={u.status === "banned" ? "outline" : "destructive"} onClick={() => banToggle(u)}>{u.status === "banned" ? "unban" : "ban"}</Button>
                      <Button size="sm" variant="ghost" onClick={() => adjustPoints(u)}>points</Button>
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
