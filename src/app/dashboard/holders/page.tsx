import { getServices, requireSession, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { HoldersView } from "@/components/console/holders-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Holders" };

export default async function DashboardHoldersPage() {
  const s = await getServices();
  await requireSession(s);
  const t = dict(await currentLocale());
  return <HoldersView t={t} />;
}
