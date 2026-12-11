import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AvailabilitySearch } from "@/components/availability-search";
import { getServices, getSessionUser, currentLocale } from "@/lib/server";
import { dict, maskFqdn } from "@/lib/i18n";
import { SettingKeys } from "@/modules/settings/service";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const s = await getServices();
  const locale = await currentLocale();
  const t = dict(locale);
  const [brand, wizardDone, user] = await Promise.all([
    s.settings.get(SettingKeys.brandName),
    s.settings.isWizardCompleted(),
    getSessionUser(s),
  ]);

  if (!wizardDone) {
    if (user) redirect("/setup"); // during first run the only user is the seeded admin
    return (
      <Card className="mx-auto mt-20 max-w-lg text-center">
        <CardHeader>
          <CardTitle>Setup in progress</CardTitle>
          <CardDescription>{t.setupRequired}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const all = await s.suffixes.listAll();
  const enabled = all.filter((x) => x.enabled);
  const [activeCount, recent] = await Promise.all([s.domains.countActive(), s.domains.recentRegistrations(5)]);

  return (
    <div className="space-y-5">
      <section className="pt-10 text-center">
        <h1 className="text-[34px] font-bold leading-tight tracking-tight">{t.search}</h1>
        <p className="mb-7 mt-1.5 text-muted-foreground">{brand ?? "Registry"} · {t.tagline}</p>
        {enabled.length > 0 ? (
          <AvailabilitySearch suffixes={enabled.map((x) => x.etld)} checkLabel={t.check} nameLabel="domain name" />
        ) : (
          <p className="text-sm text-muted-foreground">No suffixes published yet — the registry catalog has not been synced.</p>
        )}
      </section>

      {all.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Suffixes &amp; pricing</CardTitle>
            <CardDescription>Full tiers and premium pricing on the pricing page.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b bg-muted">
                    <th className="h-9 px-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">suffix</th>
                    <th className="h-9 px-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">1 year</th>
                    <th className="h-9 px-3.5" />
                  </tr>
                </thead>
                <tbody>
                  {all.map((x) => (
                    <tr key={x.etld} className="border-b transition-colors last:border-0 hover:bg-muted/60">
                      <td className="px-3.5 py-2.5">
                        <code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">.{x.etld}</code>
                      </td>
                      <td className="px-3.5 py-2.5">{x.priceTiers.find((p) => p.years === 1)?.price ?? "—"} pts</td>
                      <td className="px-3.5 py-2.5">{x.enabled ? <Badge variant="ok">open</Badge> : <Badge variant="bad">off</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[13px] text-muted-foreground">
              See <Link href="/pricing" className="text-brand hover:underline">pricing</Link> for multi-year tiers, premium pricing and caps.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Card>
          <CardContent className="pt-5">
            <b className="block text-[22px] font-bold tracking-tight">{activeCount}</b>
            <span className="text-xs text-muted-foreground">active domains</span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <b className="block text-[22px] font-bold tracking-tight">{all.length}</b>
            <span className="text-xs text-muted-foreground">suffixes</span>
          </CardContent>
        </Card>
      </div>

      {recent.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t.recentRegistrations}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-[13px]">
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.fqdn} className="border-b transition-colors last:border-0 hover:bg-muted/60">
                      <td className="px-3.5 py-2.5">
                        <code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">{maskFqdn(r.fqdn)}</code>
                      </td>
                      <td className="px-3.5 py-2.5 text-[13px] text-muted-foreground">{new Date(r.registeredAt).toISOString().slice(0, 10)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
