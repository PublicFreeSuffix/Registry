import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Globe, IdCard, Layers, Network, ReceiptText, ScrollText, Settings, ShieldAlert, Ticket, Users } from "lucide-react";
import { getServices, requireSession, isAdmin } from "@/lib/server";
import { Card, CardContent } from "@/components/ui/card";
import { adminNavItems } from "@/components/shell/nav-items";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin console" };

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  gauge: Layers, users: Users, globe: Globe, network: Network, receipt: ReceiptText,
  idcard: IdCard, ticket: Ticket, shield: ShieldAlert, scroll: ScrollText, layers: Layers, settings: Settings,
};

export default async function AdminOverviewPage() {
  const s = await getServices();
  const user = await requireSession(s);
  if (!isAdmin(user)) redirect("/dashboard");

  const [userCount, suffixes] = await Promise.all([
    s.users.count(),
    s.suffixes.listAll(),
  ]);
  const openSuffixes = suffixes.filter((x) => x.enabled).length;

  const stats = [
    { label: "users", value: String(userCount) },
    { label: "suffixes open", value: `${openSuffixes}/${suffixes.length}` },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Admin console</h1>
        <p className="text-sm text-muted-foreground">Signed in as {user.email} · {user.role}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map((st) => (
          <Card key={st.label}>
            <CardContent className="pt-5">
              <b className="block text-[22px] font-bold tracking-tight">{st.value}</b>
              <span className="text-xs text-muted-foreground">{st.label}</span>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {adminNavItems().map((item) => {
          const Icon = ICONS[item.icon] ?? Layers;
          return (
            <Link key={item.href} href={item.href} className="group rounded-lg border bg-card p-4 transition-colors hover:bg-accent">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-md bg-brand/10 text-brand">
                  <Icon className="size-4" />
                </div>
                <span className="font-medium">{item.label}</span>
                <ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
