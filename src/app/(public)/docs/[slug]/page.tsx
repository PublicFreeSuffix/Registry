import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { getServices, currentLocale } from "@/lib/server";
import { SettingKeys } from "@/modules/settings/service";
import { LEGAL_SLUGS, isLegalSlug, legalDoc, renderVars, type LegalBlock, type LegalVars } from "@/lib/legal";

export const dynamic = "force-dynamic";

const DOC_TITLES: Record<string, { en: string; zh: string }> = {
  faq: { en: "FAQ", zh: "常见问题" },
  terms: { en: "Terms of Service", zh: "服务条款" },
  privacy: { en: "Privacy Policy", zh: "隐私政策" },
  "acceptable-use": { en: "Acceptable Use Policy", zh: "可接受使用政策" },
  "whois-policy": { en: "WHOIS & Verification Policy", zh: "WHOIS 与验证政策" },
  "transfer-policy": { en: "Transfer Policy", zh: "过户政策" },
};

function docTitle(slug: string, locale: string): string {
  const t = DOC_TITLES[slug]!;
  return locale === "zh" ? t.zh : t.en;
}

function renderBlocks(blocks: LegalBlock[]) {
  return blocks.map((b, i) => {
    if ("h" in b) return <h2 key={i} className="mt-5 text-[17px] font-semibold tracking-tight first:mt-0">{b.h}</h2>;
    if ("li" in b)
      return (
        <ul key={i} className="my-3 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed">
          {b.li.map((x, j) => <li key={j}>{x}</li>)}
        </ul>
      );
    return <p key={i} className="my-3 text-[14px] leading-relaxed">{b.p}</p>;
  });
}

export default async function DocsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isLegalSlug(slug)) notFound();
  const s = await getServices();
  const locale = await currentLocale();
  const current = slug;

  const vals = await s.settings.getAll([
    SettingKeys.brandName,
    SettingKeys.contactEmail,
    SettingKeys.abuseEmail,
    SettingKeys.forumUrl,
    SettingKeys.telegramUrl,
  ] as never);

  const vars: LegalVars = {
    brand: vals[SettingKeys.brandName] ?? "Registry",
    portalUrl: process.env.PORTAL_ORIGIN ?? "https://portal.example.com",
    contactEmail: vals[SettingKeys.contactEmail] ?? "contact@example.com",
    abuseEmail: vals[SettingKeys.abuseEmail] ?? "abuse@example.com",
    forum: vals[SettingKeys.forumUrl] || "—",
    telegram: vals[SettingKeys.telegramUrl] || "—",
  };

  const blocks = legalDoc(current, locale).map((b) => {
    if ("p" in b) return { p: renderVars(b.p, vars) };
    if ("li" in b) return { li: b.li.map((x) => renderVars(x, vars)) };
    return b;
  });

  return (
    <div className="space-y-5">
      <h1 className="text-[28px] font-bold tracking-tight">{docTitle(current, locale)}</h1>
      <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-secondary/70 p-1">
        {LEGAL_SLUGS.map((x) => (
          <Link
            key={x}
            href={`/docs/${x}`}
            aria-current={x === current ? "page" : undefined}
            className={
              "inline-flex min-h-8 items-center rounded-lg px-3.5 text-[13px] no-underline transition-colors " +
              (x === current ? "bg-card font-semibold text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")
            }
          >
            {docTitle(x, locale)}
          </Link>
        ))}
      </div>
      <Card>
        <CardContent className="max-w-[70ch] pt-5 [&_b]:font-semibold">{renderBlocks(blocks)}</CardContent>
      </Card>
    </div>
  );
}
