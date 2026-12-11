import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getServices, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { SettingKeys } from "@/modules/settings/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pricing" };

function Pill({ label, ok }: { label: string; ok: boolean }) {
  return <Badge variant={ok ? "ok" : "bad"}>{label}</Badge>;
}

export default async function PricingPage() {
  const s = await getServices();
  const t = dict(await currentLocale());
  const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
  const all = await s.suffixes.listAll();

  return (
    <div className="space-y-5">
      <h1 className="text-[28px] font-bold tracking-tight">{t.pricing}</h1>
      <Card>
        <CardHeader>
          <CardDescription>
            All prices are in portal points; premium tiers override by unicode label length. {brand} is price-authoritative (docs/PLAN.md §9.1).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {all.length === 0 ? (
            <p className="text-sm text-muted-foreground">No suffixes published yet — the registry catalog has not been synced.</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b bg-muted">
                    {["suffix", "standard tiers", "premium", "label length", "IDN", "DNSSEC", ""].map((h) => (
                      <th key={h} className="h-9 whitespace-nowrap px-3.5 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {all.map((s) => (
                    <tr key={s.etld} className="border-b transition-colors last:border-0 hover:bg-muted/60">
                      <td className="px-3.5 py-2.5">
                        <code className="rounded-md bg-secondary px-2 py-0.5 font-mono text-xs">.{s.etld}</code>
                      </td>
                      <td className="px-3.5 py-2.5">{s.priceTiers.map((p) => `${p.years}y · ${p.price} pts`).join(" / ") || "—"}</td>
                      <td className="px-3.5 py-2.5">{s.premiumPriceTiers.map((p) => `≤${p.maxLen} chars · ${p.price} pts`).join(" / ") || "—"}</td>
                      <td className="px-3.5 py-2.5">{s.minLabelLength}–{s.maxLabelLength}</td>
                      <td className="px-3.5 py-2.5"><Pill label={s.idnRegistrationEnabled ? "IDN" : "no IDN"} ok={s.idnRegistrationEnabled} /></td>
                      <td className="px-3.5 py-2.5"><Pill label={s.dnssecEnabled ? "DNSSEC" : "no DNSSEC"} ok={s.dnssecEnabled} /></td>
                      <td className="px-3.5 py-2.5"><Pill label={s.enabled ? "open" : "closed"} ok={s.enabled} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
