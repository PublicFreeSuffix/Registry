import Link from "next/link";
import { ArrowRight, Globe, Network, ReceiptText, Users } from "lucide-react";
import { getServices, requireSession, isAdmin, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { StatusBadge, fmtDate } from "@/components/status";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function DashboardOverviewPage() {
  const s = await getServices();
  const user = await requireSession(s);
  const t = dict(await currentLocale());

  const [balance, domainPage] = await Promise.all([
    s.points.balance(user.id),
    s.domains.listForUser(user.id, { limit: 100 }),
  ]);
  const domains = domainPage.items;
  const live = domains.filter((d) => d.status !== "released");
  const expiringSoon = live.filter((d) => d.expiresAt !== null && d.expiresAt - Date.now() < 45 * 86400_000).length;

  const stats = [
    { label: `${t.points} ${t.balance}`, value: String(balance), icon: ReceiptText },
    { label: t.myDomains, value: String(live.length), icon: Globe },
    { label: "expiring in 45d", value: String(expiringSoon), icon: Network },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map((s2) => (
          <Card key={s2.label}>
            <CardContent className="flex items-center gap-3 pt-5">
              <div className="flex size-10 items-center justify-center rounded-md bg-brand/10 text-brand">
                <s2.icon className="size-5" />
              </div>
              <div>
                <b className="block text-[22px] font-bold tracking-tight leading-tight">{s2.value}</b>
                <span className="text-xs text-muted-foreground">{s2.label}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="brand"><Link href="/dashboard/domains"><Globe /> {t.register}</Link></Button>
        <Button asChild variant="outline"><Link href="/dashboard/dns"><Network /> {t.dns}</Link></Button>
        <Button asChild variant="outline"><Link href="/dashboard/holders"><Users /> {t.holders}</Link></Button>
        {isAdmin(user) && (
          <Button asChild variant="ghost" className="ml-auto"><Link href="/admin">Admin console <ArrowRight /></Link></Button>
        )}
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">{t.myDomains}</h2>
            <Button asChild variant="ghost" size="sm"><Link href="/dashboard/domains">All domains <ArrowRight /></Link></Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>fqdn</TableHead>
                <TableHead>{t.status}</TableHead>
                <TableHead>{t.expires}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {domains.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="py-8 text-center text-muted-foreground">
                    {t.empty} — <Link href="/dashboard/domains" className="text-brand underline-offset-4 hover:underline">{t.register}</Link>
                  </TableCell>
                </TableRow>
              ) : (
                domains.slice(0, 8).map((d) => (
                  <TableRow key={d.fqdn}>
                    <TableCell className="font-mono text-xs">{d.fqdn}</TableCell>
                    <TableCell><StatusBadge status={d.status} /></TableCell>
                    <TableCell>{fmtDate(d.expiresAt)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
