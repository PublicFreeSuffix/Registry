import { getServices, requireSession, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { DomainsView } from "@/components/console/domains-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "My domains" };

export default async function DashboardDomainsPage() {
  const s = await getServices();
  await requireSession(s);
  const t = dict(await currentLocale());
  const all = await s.suffixes.listAll();
  const suffixes = all.filter((x) => x.enabled).map((x) => ({ etld: x.etld, price1: x.priceTiers.find((p) => p.years === 1)?.price ?? null }));
  return <DomainsView t={t} suffixes={suffixes} />;
}
