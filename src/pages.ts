/**
 * src/pages.ts — SSR pages (landing / dashboard / setup). Auto-escaping via
 * esc(); geotrus tokens; en/zh; {brand} whitelabel. Pages are read-only
 * views — mutations go through the JSON API (fetch snippets inline).
 */

import { esc, layout, type Locale, type Dict } from "./ui";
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
  const t = d.dict ?? { tagline: "", search: "", check: "", available: "", taken: "", reserved: "", setupRequired: "First-run setup in progress — please come back shortly." };
  const suffixRows = d.suffixes
    .map((s) => {
      const p1 = s.priceTiers.find((p) => p.years === 1);
      return `<tr><td class="chip">${esc(s.etld)}</td><td>${p1 ? `${p1.price} pts` : "—"}</td><td>${s.enabled ? `<span class="badge-ok">${""}</span> ok` : '<span class="badge-bad">off</span>'}</td></tr>`;
    })
    .join("");
  const nav = d.user
    ? `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a><a href="/docs/faq">Docs</a><a href="/dashboard">${esc(d.dict?.dashboard ?? "Dashboard")}</a><form method="post" action="/api/auth/signout" style="display:inline"><button class="btn">${esc(d.dict?.signOut ?? "Sign out")}</button></form>`
    : `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a><a href="/docs/faq">Docs</a><a href="/login">${esc(d.dict?.signIn ?? "Sign in")}</a>`;
  const feed =
    d.stats && d.stats.registrations.length > 0
      ? `<div class="card"><h2>Recent registrations</h2><table>${d.stats.registrations
          .map((r) => `<tr><td class="chip">${esc(r.fqdn)}</td><td class="muted">${new Date(r.registeredAt).toISOString().slice(0, 10)}</td></tr>`)
          .join("")}</table></div>`
      : "";
  const body = d.setupMode
    ? `<div class="card"><h1>Setup in progress</h1><p class="muted">${esc(t.setupRequired ?? "")}</p></div>`
    : `<div class="card"><h1>${esc(t.search)}</h1>
      <div class="stats" id="searchRow">
        <input id="label" placeholder="example" style="flex:1">
        <select id="suffix">${d.suffixes.filter((s) => s.enabled).map((s) => `<option>${esc(s.etld)}</option>`).join("")}</select>
        <button onclick="doCheck()">${esc(t.check)}</button>
      </div>
      <p id="result" class="muted"></p></div>
<div class="card"><h2>Suffixes &amp; pricing</h2><table><tr><th>etld</th><th>1 year</th><th></th></tr>${suffixRows}</table></div>
${d.stats ? `<div class="stats"><div class="stat"><b>${d.stats.domains}</b>domains</div><div class="stat"><b>${d.stats.suffixes}</b>suffixes</div></div>` : ""}
${feed}
<script>
async function doCheck() {
  const label = document.getElementById('label').value.trim();
  const suffix = document.getElementById('suffix').value;
  const res = await fetch('/api/public/availability', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ label, suffix }) });
  const j = await res.json();
  const r = document.getElementById('result');
  if (!j.ok) { r.textContent = j.error.code; return; }
  r.textContent = j.data.fqdnUnicode + ' — ' + (j.data.available ? 'available' + (j.data.premium ? ' (premium)' : '') : j.data.reason ?? 'taken');
}
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav });
}

export function renderDashboardPage(d: { brand: string; locale: Locale; user: SessionUser; dict: Dict; balance: number; domains: { fqdn: string; status: string; expiresAt: number | null; handle: string | null }[]; holders: { label: string; email: string }[] }): string {
  const t = d.dict;
  const rows = d.domains
    .map(
      (x) => `<tr><td class="chip">${esc(x.fqdn)}</td><td>${esc(x.status)}</td><td>${x.expiresAt ? new Date(x.expiresAt).toISOString().slice(0, 10) : "—"}</td>
      <td><button onclick="doRenew('${esc(x.fqdn)}')">${esc(t.renew)}</button> <button onclick="doRelease('${esc(x.fqdn)}')">${esc(t.release)}</button></td></tr>`,
    )
    .join("");
  const holderRows = d.holders.map((h) => `<tr><td>${esc(h.label)}</td><td>${esc(h.email)}</td></tr>`).join("");
  const nav = `<a href="/">${esc(d.brand)}</a><a href="/dashboard">${esc(t.dashboard)}</a><form method="post" action="/api/auth/signout" style="display:inline"><button class="btn">${esc(t.signOut)}</button></form>`;
  const body = `<div class="stats"><div class="stat"><b>${d.balance}</b>${esc(t.points)} ${esc(t.balance)}</div><div class="stat"><b>${d.domains.length}</b>${esc(t.myDomains)}</div></div>
<div class="card"><h2>${esc(t.myDomains)}</h2><table><tr><th>fqdn</th><th>${esc(t.status)}</th><th>${esc(t.expires)}</th><th></th></tr>${rows}</table></div>
<div class="card"><h2>${esc(t.holders)}</h2><table><tr><th>label</th><th>email</th></tr>${holderRows}</table></div>
<script>
async function doRenew(fqdn) {
  const months = Number(prompt('months (1..36)', '12'));
  const res = await fetch('/api/me/domains/renew', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ fqdn, months }) });
  const j = await res.json(); location.reload();
  if (!j.ok) alert(j.error.code);
}
async function doRelease(fqdn) {
  if (!confirm('Release ' + fqdn + '? The name cannot be re-registered by anyone for 365 days.')) return;
  const res = await fetch('/api/me/domains/release', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ fqdn }) });
  const j = await res.json(); location.reload();
  if (!j.ok) alert(j.error.code);
}
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav });
}

export function renderSetupPage(d: { brand: string; locale: Locale; steps: string[] }): string {
  const steps = ["brand", "contact", "abuse", "forum", "telegram", "seus"];
  const body = `<h1>First-run setup</h1>
<div class="card"><p class="muted">completed: ${esc(d.steps.join(", ") || "none")}</p>
<form onsubmit="return saveStep(event)">
  <p><label>step</label><select id="step">${steps.map((s) => `<option>${s}</option>`).join("")}</select></p>
  <p><label>brandName</label><input id="brandName"></p>
  <p><label>brandCopyright</label><input id="brandCopyright"></p>
  <p><label>contactEmail</label><input id="contactEmail"></p>
  <p><label>abuseEmail</label><input id="abuseEmail"></p>
  <p><label>forumUrl</label><input id="forumUrl"></p>
  <p><label>telegramUrl</label><input id="telegramUrl"></p>
  <p><label>gatewayUrl</label><input id="gatewayUrl"></p>
  <p><label>gatewaySecret (≥32)</label><input id="gatewaySecret" type="password"></p>
  <p><label>gatewayCallbackSecret (≥32)</label><input id="gatewayCallbackSecret" type="password"></p>
  <button>save step</button>
</form></div>
<script>
async function saveStep(ev) {
  ev.preventDefault();
  const g = (id) => { const v = document.getElementById(id).value.trim(); return v === '' ? undefined : v; };
  const payload = { step: document.getElementById('step').value };
  for (const k of ['brandName','brandCopyright','contactEmail','abuseEmail','forumUrl','telegramUrl','gatewayUrl','gatewaySecret','gatewayCallbackSecret']) {
    const v = g(k); if (v !== undefined) payload[k] = v;
  }
  const res = await fetch('/api/setup/step', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(payload) });
  const j = await res.json();
  if (j.ok && j.data.allDone) { location.href = '/'; return false; }
  if (!j.ok) alert(j.error.code); else alert('step saved: ' + j.data.completedSteps.join(', '));
  return false;
}
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body });
}
