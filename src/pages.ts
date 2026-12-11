/**
 * src/pages.ts — SSR pages (landing / setup wizard). Composed from the
 * ui.ts component kit; auto-escaping via esc(); en/zh; {brand} whitelabel.
 * Pages are read-only views — mutations go through the JSON API.
 * (Legacy renderDashboardPage removed: the console in views/console.ts
 * replaced it; pages keep no fetch surface beyond the landing search.)
 */

import { esc, layout, type Locale, type Dict, card, field, btn, banner, statCard, tableWrap } from "./ui";
import type { SessionUser } from "./core/kernel";

export interface LandingData {
  brand: string;
  locale: Locale;
  user: SessionUser | null;
  dict: Dict | null;
  setupMode: boolean;
  suffixes: { etld: string; priceTiers: { years: number; price: number }[]; enabled: boolean }[];
  stats: { domains: number; suffixes: number; registrations: { fqdn: string; registeredAt: number }[] } | null;
}

export function renderLandingPage(d: LandingData): string {
  const t = d.dict ?? {
    tagline: "",
    search: "Find your domain",
    check: "Check",
    available: "available",
    taken: "taken",
    reserved: "reserved",
    setupRequired: "First-run setup in progress — please come back shortly.",
    myDomains: "My domains",
    recentRegistrations: "Recent registrations",
  };
  const suffixRows = d.suffixes
    .map((s) => {
      const p1 = s.priceTiers.find((p) => p.years === 1);
      const status = s.enabled ? `<span class="badge-ok">open</span>` : `<span class="badge-bad">off</span>`;
      return `<tr><td><span class="chip">.${esc(s.etld)}</span></td><td>${p1 ? `${p1.price} pts` : "—"}</td><td>${status}</td></tr>`;
    })
    .join("");
  const nav = d.user
    ? `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a><a href="/docs/faq">Docs</a><a href="/dashboard">${esc(d.dict?.dashboard ?? "Dashboard")}</a><form method="post" action="/api/auth/signout"><button class="sm">${esc(d.dict?.signOut ?? "Sign out")}</button></form>`
    : `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a><a href="/docs/faq">Docs</a><a href="/login">${esc(d.dict?.signIn ?? "Sign in")}</a>`;
  const feed =
    d.stats && d.stats.registrations.length > 0
      ? card(
          tableWrap(
            "recentTable",
            d.stats.registrations
              .map((r) => `<tr><td><span class="chip">${esc(r.fqdn)}</span></td><td class="muted">${new Date(r.registeredAt).toISOString().slice(0, 10)}</td></tr>`)
              .join(""),
          ),
          { title: t.recentRegistrations },
        )
      : "";
  const body = d.setupMode
    ? card(`<p class="muted">${esc(t.setupRequired ?? "")}</p>`, { title: "Setup in progress" })
    : `<div class="hero">
      <h1>${esc(t.search)}</h1>
      <p class="sub">${esc(t.tagline)}</p>
      <form class="searchbar" id="searchForm" onsubmit="return doCheck(event)">
        <input id="label" placeholder="example" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="domain name">
        <select id="suffix" aria-label="suffix">${d.suffixes.filter((s) => s.enabled).map((s) => `<option>${esc(s.etld)}</option>`).join("")}</select>
        <button type="submit" class="primary">${esc(t.check)}</button>
      </form>
      ${banner("result", "info")}
    </div>
${d.suffixes.length ? card(tableWrap("suffixTable", `<tr><th>suffix</th><th>1 year</th><th></th></tr>${suffixRows}`), { title: "Suffixes & pricing", sub: "Full tiers and premium pricing on the pricing page." }) : ""}
${d.stats ? `<div class="stats">${statCard(String(d.stats.domains), "domains")}${statCard(String(d.stats.suffixes), "suffixes")}</div>` : ""}
${feed}
<script>
async function doCheck(ev) {
  ev.preventDefault();
  const label = document.getElementById('label').value.trim().toLowerCase();
  const suffix = document.getElementById('suffix').value;
  const r = document.getElementById('result');
  r.className = 'banner';
  if (!label) { r.className = 'banner err show'; r.textContent = 'enter a name first'; return false; }
  try {
    const res = await fetch('/api/public/availability', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: label, suffix: suffix }) });
    const j = await res.json();
    if (!j.ok) { r.className = 'banner err show'; r.textContent = j.error.code; return false; }
    r.textContent = j.data.fqdnUnicode + ' — ' + (j.data.available ? 'available' + (j.data.premium ? ' (premium)' : '') : (j.data.reason ?? 'taken'));
    r.className = 'banner ' + (j.data.available ? 'ok' : 'err') + ' show';
  } catch (e) { r.className = 'banner err show'; r.textContent = 'network error'; }
  return false;
}
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav, title: d.brand });
}

/* ---------------------------- setup wizard ---------------------------- */

const SETUP_STEPS = ["brand", "contact", "abuse", "forum", "telegram", "seus"] as const;

const STEP_META: Record<(typeof SETUP_STEPS)[number], { title: string; hint: string; fields: { id: string; label: string; type?: string; placeholder?: string; hint?: string }[] }> = {
  brand: {
    title: "Brand",
    hint: "Public-facing name shown in the header, docs and mail-free notices.",
    fields: [
      { id: "brandName", label: "Brand name", placeholder: "Acme Registry" },
      { id: "brandCopyright", label: "Copyright line", placeholder: "© Acme" },
    ],
  },
  contact: { title: "Contact", hint: "Shown on public pages for general inquiries.", fields: [{ id: "contactEmail", label: "Contact email", type: "email", placeholder: "hello@example.com" }] },
  abuse: { title: "Abuse", hint: "Published abuse contact; reports are tracked with hashed reporter IPs.", fields: [{ id: "abuseEmail", label: "Abuse email", type: "email", placeholder: "abuse@example.com" }] },
  forum: { title: "Forum", hint: "Community link (optional).", fields: [{ id: "forumUrl", label: "Forum URL", type: "url", placeholder: "https://forum.example.com" }] },
  telegram: { title: "Telegram", hint: "Community link (optional).", fields: [{ id: "telegramUrl", label: "Telegram URL", type: "url", placeholder: "https://t.me/example" }] },
  seus: {
    title: "SEUS gateway",
    hint: "The registry gateway this portal drives. Secrets must be ≥32 chars; both secrets are the portal↔gateway HMAC pair.",
    fields: [
      { id: "gatewayUrl", label: "Gateway URL", placeholder: "https://registry.example.com/api/internal/registrar" },
      { id: "gatewaySecret", label: "Gateway secret", type: "password", hint: "≥32 chars" },
      { id: "gatewayCallbackSecret", label: "Callback secret", type: "password", hint: "same value as gateway secret in the standard wiring" },
    ],
  },
};

export function renderSetupPage(d: { brand: string; locale: Locale; steps: string[] }): string {
  const done = new Set(d.steps);
  const current = SETUP_STEPS.find((s) => !done.has(s)) ?? SETUP_STEPS[0]!;
  const stepper = SETUP_STEPS.map((s, i) => {
    const cls = done.has(s) ? "done" : s === current ? "current" : "";
    const mark = done.has(s) ? "✓" : String(i + 1);
    return `<div class="step-item ${cls}"><span class="dot">${mark}</span>${esc(STEP_META[s]!.title)}</div>`;
  }).join("");
  const stepChips = SETUP_STEPS.map(
    (s) => `<a class="tab${s === current ? " active" : ""}" href="#step-${s}" data-step="${s}">${esc(STEP_META[s]!.title)}</a>`,
  ).join("");
  const sections = SETUP_STEPS.map((s) => {
    const meta = STEP_META[s]!;
    const fields = meta.fields
      .map((f) =>
        field(
          f.label,
          `<input id="${f.id}" type="${f.type ?? "text"}" placeholder="${esc(f.placeholder ?? "")}" ${f.type === "password" ? 'autocomplete="new-password"' : 'autocomplete="off"'} spellcheck="false">`,
          { forId: f.id, hint: f.hint, wide: (f.type ?? "") === "url" || f.id.startsWith("gateway") },
        ),
      )
      .join("");
    return `<section id="step-${s}" data-step="${s}" ${s === current ? "" : "hidden"}>
      <h2>${esc(meta.title)}</h2>
      <p class="sub">${esc(meta.hint)}</p>
      <div class="form-grid">${fields}</div>
      <div class="form-actions">${btn(done.has(s) ? "Save changes" : "Save & continue", { kind: "primary", type: "submit", onclick: "saveStep(event)" })}</div>
    </section>`;
  }).join("");
  const body = `<h1>First-run setup</h1>
${card(
  `<div class="steps" role="list">${stepper}</div>`,
  { sub: "The portal opens to visitors once every step is saved." },
)}
<form id="setupForm" onsubmit="return saveStep(event)">
  <div id="tabs">${stepChips}</div>
  ${card(sections)}
</form>
${banner("setupResult", "info")}
<script>
let currentStep = '${current}';
function showStep(name) {
  currentStep = name;
  for (const s of document.querySelectorAll('section[data-step]')) s.hidden = s.dataset.step !== name;
  for (const c of document.querySelectorAll('#tabs [data-step]')) c.classList.toggle('active', c.dataset.step === name);
  const firstIncomplete = document.querySelector('.step-item:not(.done)');
  if (firstIncomplete) firstIncomplete.classList.add('current');
}
document.querySelectorAll('#tabs [data-step]').forEach((c) => c.addEventListener('click', (ev) => { ev.preventDefault(); showStep(c.dataset.step); }));
async function saveStep(ev) {
  ev.preventDefault();
  const g = (id) => { const v = document.getElementById(id).value.trim(); return v === '' ? undefined : v; };
  const payload = { step: currentStep };
  const META = ${JSON.stringify(SETUP_STEPS.map((s) => [s, STEP_META[s]!.fields]))};
  for (const [stepKey, fields] of META) {
    if (stepKey !== currentStep) continue;
    for (const fld of fields) { const v = g(fld.id); if (v !== undefined) payload[fld.id] = v; }
  }
  const res = await fetch('/api/setup/step', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const j = await res.json();
  const r = document.getElementById('setupResult');
  if (j.ok && j.data.allDone) { location.href = '/'; return false; }
  if (!j.ok) { r.className = 'banner err show'; r.textContent = j.error.code + (j.error.message ? ' — ' + j.error.message : ''); return false; }
  r.className = 'banner ok show'; r.textContent = 'saved ✓';
  setTimeout(() => location.reload(), 600);
  return false;
}
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav: `<a href="/">${esc(d.brand)}</a>`, title: "First-run setup" });
}
