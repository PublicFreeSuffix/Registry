import { getServices, requireSession, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { TransfersView } from "@/components/console/transfers-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Transfers" };

export default async function DashboardTransfersPage() {
  const s = await getServices();
  await requireSession(s);
  const t = dict(await currentLocale());
  return <TransfersView t={t} />;
}
