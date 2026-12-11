import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { getServices, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { SettingKeys } from "@/modules/settings/service";

export const dynamic = "force-dynamic";

const DOC_SLUGS = ["faq", "terms", "privacy", "whois-policy", "transfer-policy"] as const;
type DocSlug = (typeof DOC_SLUGS)[number];
const DOC_TITLES: Record<DocSlug, string> = {
  faq: "FAQ",
  terms: "Terms of Service",
  privacy: "Privacy Policy",
  "whois-policy": "WHOIS & Verification Policy",
  "transfer-policy": "Transfer Policy",
};

function docBody(slug: DocSlug, brand: string): React.ReactNode {
  const b = brand;
  switch (slug) {
    case "faq":
      return (
        <>
          <p><b>How do I register a domain?</b><br />Sign in with an invite code, add a WHOIS contact (holder), pick a name and confirm — points are charged and the name is live once the registry provisions the zone.</p>
          <p><b>What is a holder?</b><br />The WHOIS contact profile attached to your domains. Lifecycle notifications are delivered by the registry to the holder&apos;s mailbox — the portal itself sends no email.</p>
          <p><b>How do renewals work?</b><br />Renew by months (1–36) from the dashboard; expired names inside the hold window revive automatically on renewal.</p>
          <p><b>What happens on release?</b><br />The name is soft-deleted at the registry and enters a 365-day cooldown during which nobody can re-register it.</p>
        </>
      );
    case "terms":
      return (
        <p>By using {b} you agree to: (1) provide accurate WHOIS contact data and keep it verified; (2) not use registered names for unlawful activity — abuse reports are investigated and violating names are suspended; (3) points are a prepaid balance, non-transferable outside the portal except via the documented name-transfer flow; (4) names may be suspended at registry or registry-operator discretion for policy violations.</p>
      );
    case "privacy":
      return (
        <p>{b} stores your account identity from the OAuth provider, your WHOIS contact profiles and operational logs. We do not send email: lifecycle notices are delivered by the registry to the holder mailbox. WHOIS data of registered names is published per registry policy; verification reminders reference the holder mailbox only. Abuse reports keep a hashed reporter IP. You may decommission your account once it holds no domains, which anonymizes the profile.</p>
      );
    case "whois-policy":
      return (
        <p>Every registration attaches a WHOIS holder profile. The registry runs a periodic verification window: you must confirm holder data via the mailed verification link within the deadline, or the domain enters WHOIS hold (delegation stopped, still renewable). Unverified profiles block new registrations. Data shown publicly follows the registry&apos;s WHOIS redaction policy.</p>
      );
    case "transfer-policy":
      return (
        <p>Intra-portal name transfers: the current owner generates a one-time transfer code (shown once, valid 7 days). The recipient confirms with the code and their holder profile; ownership moves immediately and the registry contact (WHOIS) is rebound in the same flow. Transfers are free of points; the 365-day release cooldown is unaffected. Report fraudulent transfers via the abuse form.</p>
      );
  }
}

export default async function DocsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!DOC_SLUGS.includes(slug as DocSlug)) notFound();
  const s = await getServices();
  const t = dict(await currentLocale());
  const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
  const current = slug as DocSlug;
  return (
    <div className="space-y-5">
      <h1 className="text-[28px] font-bold tracking-tight">{DOC_TITLES[current]}</h1>
      <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-secondary/70 p-1">
        {DOC_SLUGS.map((x) => (
          <Link
            key={x}
            href={`/docs/${x}`}
            aria-current={x === current ? "page" : undefined}
            className={
              "inline-flex min-h-8 items-center rounded-lg px-3.5 text-[13px] no-underline transition-colors " +
              (x === current ? "bg-card font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")
            }
          >
            {DOC_TITLES[x]}
          </Link>
        ))}
      </div>
      <Card>
        <CardContent className="max-w-[70ch] pt-5 [&_b]:font-semibold [&_p]:my-3">{docBody(current, brand)}</CardContent>
      </Card>
    </div>
  );
}
