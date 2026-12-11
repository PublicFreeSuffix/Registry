"use client";

/**
 * AccountView — points history, sessions, linked sign-in methods, invite
 * stats, and the double-confirmed decommission flow.
 */

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDialogs } from "@/components/dialog-host";
import { fmtDate, fmtDateTime } from "@/components/status";
import { api, errText } from "@/lib/api-client";
import type { Dict } from "@/lib/i18n";

type PointsRow = { createdAt: number; delta: number; reason: string; ref?: string | null };
type SessionRow = { id: string; createdAt: number; lastSeen: number; expiresAt: number };
type Binding = { id: string; provider: string; emailAtProvider: string; createdAt: number };

export function AccountView({ t, providers }: { t: Dict; providers: string[] }) {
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
        const [r, b, inv] = await Promise.all([
          api<{ sessions: SessionRow[] }>("GET", "/api/me/sessions"),
          api<{ bindings: Binding[] }>("GET", "/api/me/bindings"),
          api<{ generated: number; used: number }>("GET", "/api/me/invites"),
        ]);
        setSessions(r.sessions);
        setBindings(b.bindings);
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
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t.points} · {t.pointsHistory}</CardTitle>
          <CardDescription>Every register, renew and release lands here as a ledger row.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>time</TableHead>
                <TableHead>delta</TableHead>
                <TableHead>reason</TableHead>
                <TableHead>ref</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {points.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">{t.empty}</TableCell></TableRow>
              ) : (
                points.map((p, i) => (
                  <TableRow key={i}>
                    <TableCell>{fmtDateTime(p.createdAt)}</TableCell>
                    <TableCell className={p.delta > 0 ? "text-success" : p.delta < 0 ? "text-destructive" : ""}>{p.delta}</TableCell>
                    <TableCell>{p.reason}</TableCell>
                    <TableCell className="font-mono text-xs">{p.ref ?? ""}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          {cursor && <Button variant="ghost" onClick={() => loadPoints()}>Load more</Button>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.invites}</CardTitle>
        </CardHeader>
        <CardContent><p className="text-[13px] text-muted-foreground">{invites || "…"}</p></CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.sessions}</CardTitle>
          <CardDescription>Revoke individual devices, or sign out everywhere at once.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>created</TableHead>
                <TableHead>last seen</TableHead>
                <TableHead>expires</TableHead>
                <TableHead className="w-px" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {sessions.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">{t.empty}</TableCell></TableRow>
              ) : (
                sessions.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>{fmtDateTime(s.createdAt)}</TableCell>
                    <TableCell>{fmtDateTime(s.lastSeen)}</TableCell>
                    <TableCell>{fmtDate(s.expiresAt)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <Button size="sm" variant="outline" className="text-destructive" onClick={() => revokeSession(s.id)}>revoke</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <Button variant="destructive" onClick={revokeAll}>Sign out everywhere</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.linkedSignIn}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>provider</TableHead>
                <TableHead>email at provider</TableHead>
                <TableHead>linked at</TableHead>
                <TableHead className="w-px" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {bindings.length === 0 ? (
                <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">link a provider below</TableCell></TableRow>
              ) : (
                bindings.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>{b.provider}</TableCell>
                    <TableCell>{b.emailAtProvider}</TableCell>
                    <TableCell>{fmtDate(b.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end">
                        <Button size="sm" variant="outline" className="text-destructive" onClick={() => unlink(b)}>unlink</Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <div className="flex flex-wrap gap-2.5">
            {providers.map((p) => (
              <Button key={p} variant="outline" onClick={() => { location.href = `/auth/${p}/link`; }}>Link {p}</Button>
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
    </div>
  );
}
