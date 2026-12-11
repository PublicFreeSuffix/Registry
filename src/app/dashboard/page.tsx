import { redirect } from "next/navigation";
import { getServices, getSessionUser, isAdmin, currentLocale } from "@/lib/server";
import { dict, type Dict } from "@/lib/i18n";
import { ConsoleDashboard, type ConsoleSeed } from "@/components/console-dashboard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const s = await getServices();
  const user = await getSessionUser(s);
  if (!user) redirect("/login");
  const t: Dict = dict(await currentLocale());

  if (!(await s.settings.isWizardCompleted())) redirect("/setup");

  const all = await s.suffixes.listAll();
  const seed: ConsoleSeed = {
    user: { email: user.email, role: user.role, status: user.status },
    balance: await s.points.balance(user.id),
    suffixes: all.filter((x) => x.enabled).map((x) => ({ etld: x.etld, price1: x.priceTiers.find((p) => p.years === 1)?.price ?? null })),
    providers: s.oauthProviders.map((p) => p.name),
    isAdmin: isAdmin(user),
    t,
  };
  return <ConsoleDashboard seed={seed} />;
}
