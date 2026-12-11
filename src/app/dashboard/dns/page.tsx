import { getServices, requireSession, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { DnsView } from "@/components/console/dns-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "DNS" };

export default async function DashboardDnsPage() {
  const s = await getServices();
  await requireSession(s);
  const t = dict(await currentLocale());
  return <DnsView t={t} />;
}
