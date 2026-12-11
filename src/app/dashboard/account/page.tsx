import { getServices, requireSession, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { AccountView } from "@/components/console/account-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account" };

export default async function DashboardAccountPage() {
  const s = await getServices();
  await requireSession(s);
  const t = dict(await currentLocale());
  return <AccountView t={t} providers={s.oauthProviders.map((p) => p.name)} />;
}
