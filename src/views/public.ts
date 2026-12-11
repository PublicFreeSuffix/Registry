/**
 * src/views/public.ts — visitor SSR pages: pricing table + whitelabel docs
 * (FAQ / Terms / Privacy / WHOIS policy / Transfer policy, {brand}-replaced).
 * Composed from the ui.ts component kit; fully escaped; edge-friendly.
 */

import { esc, layout, type Locale, type Dict, card, tableWrap, segmentedTabs, banner } from "../ui";

export interface PricingData {
  brand: string;
  locale: Locale;
  dict: Dict | null;
  user: { id: string; role: string } | null;
  suffixes: { etld: string; enabled: boolean; priceTiers: { years: number; price: number }[]; premiumPriceTiers: { maxLen: number; price: number }[]; minLabelLength: number; maxLabelLength: number; idnRegistrationEnabled: boolean; dnssecEnabled: boolean; perUserCap: number | null }[];
}

function pill(label: string, ok: boolean): string {
  return `<span class="badge-${ok ? "ok" : "bad"}">${esc(label)}</span>`;
}

export function renderPricingPage(d: PricingData): string {
  const rows = d.suffixes
    .map((s) => {
      const tiers = s.priceTiers.map((p) => `${p.years}y · ${p.price} pts`).join(" / ") || "—";
      const prem = s.premiumPriceTiers.map((p) => `≤${p.maxLen} chars · ${p.price} pts`).join(" / ");
      return `<tr><td><span class="chip">.${esc(s.etld)}</span></td><td>${esc(tiers)}</td><td>${esc(prem || "—")}</td><td>${s.minLabelLength}–${s.maxLabelLength}</td><td>${pill(s.idnRegistrationEnabled ? "IDN" : "no IDN", s.idnRegistrationEnabled)}</td><td>${pill(s.dnssecEnabled ? "DNSSEC" : "no DNSSEC", s.dnssecEnabled)}</td><td>${pill(s.enabled ? "open" : "closed", s.enabled)}</td></tr>`;
    })
    .join("");
  const table = d.suffixes.length
    ? tableWrap(
        "pricingTable",
        `<tr><th>suffix</th><th>standard tiers</th><th>premium</th><th>label length</th><th>IDN</th><th>DNSSEC</th><th></th></tr>${rows}`,
      )
    : banner("pricingEmpty", "info", "No suffixes published yet — the registry catalog has not been synced.");
  const body = `<h1>Pricing</h1>
${card(
  `${table}`,
  { sub: "All prices are in portal points; premium tiers override by unicode label length. The portal is price-authoritative (docs/PLAN.md §9.1)." },
)}`;
  return layout({ brand: d.brand, locale: d.locale, body, nav: navFor(d), title: "Pricing" });
}

export const DOC_SLUGS = ["faq", "terms", "privacy", "whois-policy", "transfer-policy"] as const;
export type DocSlug = (typeof DOC_SLUGS)[number];

const DOC_TITLES: Record<DocSlug, string> = {
  faq: "FAQ",
  terms: "Terms of Service",
  privacy: "Privacy Policy",
  "whois-policy": "WHOIS & Verification Policy",
  "transfer-policy": "Transfer Policy",
};

function docBody(slug: DocSlug, brand: string): string {
  const b = esc(brand);
  switch (slug) {
    case "faq":
      return `<p><b>How do I register a domain?</b><br>Sign in with an invite code, add a WHOIS contact (holder), pick a name and confirm — points are charged and the name is live once the registry provisions the zone.</p>
<p><b>What is a holder?</b><br>The WHOIS contact profile attached to your domains. Lifecycle notifications are delivered by the registry to the holder's mailbox — the portal itself sends no email.</p>
<p><b>How do renewals work?</b><br>Renew by months (1–36) from the dashboard; expired names inside the hold window revive automatically on renewal.</p>
<p><b>What happens on release?</b><br>The name is soft-deleted at the registry and enters a 365-day cooldown during which nobody can re-register it.</p>`;
    case "terms":
      return `<p>By using ${b} you agree to: (1) provide accurate WHOIS contact data and keep it verified; (2) not use registered names for unlawful activity — abuse reports are investigated and violating names are suspended; (3) points are a prepaid balance, non-transferable outside the portal except via the documented name-transfer flow; (4) names may be suspended at registry or registry-operator discretion for policy violations.</p>`;
    case "privacy":
      return `<p>${b} stores your account identity from the OAuth provider, your WHOIS contact profiles and operational logs. We do not send email: lifecycle notices are delivered by the registry to the holder mailbox. WHOIS data of registered names is published per registry policy; verification reminders reference the holder mailbox only. Abuse reports keep a hashed reporter IP. You may decommission your account once it holds no domains, which anonymizes the profile.</p>`;
    case "whois-policy":
      return `<p>Every registration attaches a WHOIS holder profile. The registry runs a periodic verification window: you must confirm holder data via the mailed verification link within the deadline, or the domain enters WHOIS hold (delegation stopped, still renewable). Unverified profiles block new registrations. Data shown publicly follows the registry's WHOIS redaction policy.</p>`;
    case "transfer-policy":
      return `<p>Intra-portal name transfers: the current owner generates a one-time transfer code (shown once, valid 7 days). The recipient confirms with the code and their holder profile; ownership moves immediately and the registry contact (WHOIS) is rebound in the same flow. Transfers are free of points; the 365-day release cooldown is unaffected. Report fraudulent transfers via the abuse form.</p>`;
  }
}

export function renderDocsPage(d: { brand: string; locale: Locale; dict: Dict | null; user: { id: string; role: string } | null; slug: DocSlug }): string {
  const tabs = `<div id="tabs">${DOC_SLUGS.map(
    (s) =>
      s === d.slug
        ? `<a class="tab active" href="/docs/${s}" aria-current="page">${esc(DOC_TITLES[s])}</a>`
        : `<a class="tab" href="/docs/${s}">${esc(DOC_TITLES[s])}</a>`,
  ).join("")}</div>`;
  const body = `<h1>${esc(DOC_TITLES[d.slug])}</h1>
${tabs}
${card(`<article style="max-width:70ch">${docBody(d.slug, d.brand)}</article>`)}`;
  return layout({ brand: d.brand, locale: d.locale, body, nav: navFor(d), title: DOC_TITLES[d.slug] });
}

function navFor(d: { brand: string; locale: Locale; dict: Dict | null; user: { id: string; role: string } | null }): string {
  const t = d.dict;
  const adminLink = d.user && (d.user.role === "admin" || d.user.role === "super_admin") ? `<a href="/admin">${esc(t?.admin ?? "Admin")}</a>` : "";
  return `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a><a href="/docs/faq">Docs</a>${d.user ? `<a href="/dashboard">${esc(t?.dashboard ?? "Dashboard")}</a>${adminLink}` : `<a href="/login">${esc(t?.signIn ?? "Sign in")}</a>`}`;
}
