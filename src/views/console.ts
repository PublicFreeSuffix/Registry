/**
 * src/views/console.ts — user-facing SSR shells: login page + the full
 * self-service console (domains / DNS / holders / transfers / account).
 *
 * Composition discipline (ui-craft):
 *  - SSR markup is composed from the reusable component kit in ui.ts
 *    (card / field / btn / banner / statCard / tableWrap / segmentedTabs).
 *  - Client behavior is composed from the shared runtime in kit.ts
 *    (api / toast / <dialog> helpers / table kit / busy) — no alert(),
 *    confirm() or prompt() anywhere.
 *  - Client JS is DOM-built only (createElement + textContent) — user data is
 *    never interpolated into HTML strings, so XSS-by-construction is impossible.
 *  - All mutations go through the JSON API with zod-validated payloads.
 */

import { esc, layout, type Locale, type Dict, card, field, btn, banner, statCard, tableWrap, segmentedTabs } from "../ui";
import { CLIENT_KIT } from "./kit";
import type { SessionUser } from "../core/kernel";

/* ------------------------------ login ------------------------------ */

export function renderLoginPage(d: {
  brand: string;
  locale: Locale;
  dict: Dict;
  providers: string[];
  turnstileSiteKey: string | null;
  invite: string;
  error?: string;
}): string {
  const t = d.dict;
  const GITHUB_MARK = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>`;
  const buttons = d.providers
    .map((p) => {
      const label = `Continue with ${p[0]!.toUpperCase() + p.slice(1)}`;
      const icon = p.toLowerCase() === "github" ? `${GITHUB_MARK} ` : "";
      return `<button class="oauth-btn primary" onclick="go('${esc(p)}')" aria-label="${esc(label)}">${icon}${esc(label)}</button>`;
    })
    .join("");
  const turnstile = d.turnstileSiteKey
    ? `<div class="cf-turnstile" data-sitekey="${esc(d.turnstileSiteKey)}" data-theme="auto" style="margin-top:16px"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : "";
  const errLine = d.error ? `<div class="banner err show" role="alert">${esc(d.error)}</div>` : "";
  const body = `<div class="auth-wrap">
  <div class="card auth-card">
    <div class="auth-brand">${esc(d.brand)}</div>
    <p class="muted">${esc(t.tagline)}</p>
    ${errLine}
    ${field(t.inviteCode + " · new accounts", `<input id="invite" class="mono" value="${esc(d.invite)}" placeholder="XXXX-XXXX" autocomplete="off" spellcheck="false">`, { forId: "invite", hint: "required for first-time sign-up only" })}
    ${buttons || '<div class="banner err show">no OAuth provider configured</div>'}
    ${turnstile}
    <p class="muted" style="margin-top:18px">New accounts require an invite code. Your WHOIS lifecycle mail is sent by the registry to the holder mailbox — the portal sends none.</p>
  </div>
</div>
<script>
${CLIENT_KIT}
function turnstileToken() {
  const i = document.querySelector('[name="cf-turnstile-response"]');
  return i ? i.value : undefined;
}
async function go(provider) {
  const invite = document.getElementById('invite').value.trim();
  const qs = new URLSearchParams();
  if (invite) qs.set('invite', invite);
  const tt = turnstileToken();
  if (tt) qs.set('turnstile', tt);
  location.href = '/auth/' + provider + '/start' + (qs.toString() ? '?' + qs.toString() : '');
}
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav: `<a href="/">${esc(d.brand)}</a>`, title: t.signIn });
}

/* ----------------------------- console ----------------------------- */

export interface ConsoleSeed {
  brand: string;
  locale: Locale;
  dict: Dict;
  user: SessionUser;
  balance: number;
  suffixes: { etld: string; enabled: boolean; price1: number | null }[];
  providers: string[];
  isAdmin: boolean;
}

export function renderConsolePage(d: ConsoleSeed): string {
  const t = d.dict;
  const suffixOptions = d.suffixes
    .filter((s) => s.enabled)
    .map((s) => `<option value="${esc(s.etld)}">${esc(s.etld)}${s.price1 !== null ? ` — ${s.price1} pts/yr` : ""}</option>`)
    .join("");
  const tabs = ["domains", "dns", "holders", "transfers", "account"];
  const tabLabels: Record<string, string> = { domains: t.myDomains, dns: t.dns, holders: t.holders, transfers: t.transfers, account: t.account };
  const adminLink = d.isAdmin ? `<a href="/admin">${t.admin} console</a>` : "";
  const nav = `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a><a href="/docs/faq">Docs</a>${adminLink}<a href="/dashboard#account">${esc(t.account)}</a><form method="post" action="/api/auth/signout"><button class="sm">${esc(t.signOut)}</button></form>`;

  const body = `
<div class="stats">
  ${statCard(String(d.balance), `${t.points} ${t.balance}`, { id: "statBalance" })}
  ${statCard("…", t.myDomains, { id: "statDomains" })}
  ${statCard(d.user.email, d.user.role, { cls: "mail" })}
</div>
${segmentedTabs("tabs", tabs.map((x) => ({ key: x, label: tabLabels[x] ?? x })))}

<section id="tab-domains">
  ${card(
    `<div class="form-row">
      ${field(t.nameField, `<input id="regLabel" placeholder="myname" autocomplete="off" spellcheck="false">`, { forId: "regLabel", hint: "a–z 0-9 hyphen; 3–63 chars" })}
      ${field(t.suffixLabel, `<select id="regSuffix">${suffixOptions}</select>`, { forId: "regSuffix" })}
      ${field(t.yearsLabel, `<input id="regYears" type="number" value="1" min="1" max="10">`, { forId: "regYears", slim: true })}
      ${field(t.holderLabel, `<select id="regHolder"></select>`, { forId: "regHolder" })}
      ${btn(t.register, { kind: "primary", onclick: "registerDomain(this)" })}
    </div>
    ${banner("regResult", "info")}`,
    { title: t.register, sub: "Availability is checked first; points are charged on confirmation. Premium or reserved names may be priced differently." },
  )}
  ${card(tableWrap("domainTable"), { title: t.myDomains, sub: "Renew in 1–36 month steps; released names enter a 365-day registry-wide cooldown." })}
</section>

<section id="tab-dns" hidden>
  ${card(
    `<div class="form-row">
      ${field(t.myDomains, `<select id="dnsDomain"></select>`, { forId: "dnsDomain" })}
      ${btn("Load", { onclick: "loadDns(this)" })}
      ${btn(t.exportZone, { kind: "ghost", onclick: "exportZone()" })}
      <span id="zoneMeta" class="muted" style="align-self:center"></span>
    </div>
    ${tableWrap("recordTable")}
    <div class="form-actions">
      ${btn("Enable selected", { kind: "sm", onclick: "bulkRecords('enable', this)" })}
      ${btn("Disable selected", { kind: "sm", onclick: "bulkRecords('disable', this)" })}
      ${btn("Delete selected", { kind: "sm danger", onclick: "bulkRecords('delete', this)" })}
    </div>
    <h3>${t.addRecord}</h3>
    <div class="form-row">
      ${field("Type", `<select id="recType" onchange="recTypeChanged()"><option>A</option><option>AAAA</option><option>CNAME</option><option>MX</option><option>TXT</option><option>SRV</option><option>CAA</option><option>PTR</option><option>NS</option></select>`, { slim: true })}
      ${field("Name", `<input id="recName" placeholder="www or @">`)}
      ${field("Content", `<input id="recContent" placeholder="203.0.113.10">`)}
      ${field("TTL", `<input id="recTtl" type="number" value="3600" min="60" step="60">`, { slim: true, hint: "seconds" })}
      ${btn(t.add, { kind: "primary", onclick: "addRecord(this)" })}
    </div>
    <h3>${t.batchImport}</h3>
    <div class="field wide"><label for="bindText">BIND-lite</label><textarea id="bindText" rows="4" placeholder="www 600 IN A 1.2.3.4&#10;@ MX 10 mail.example.net"></textarea></div>
    <div class="form-actions">
      ${field("Mode", `<select id="bindMode"><option value="merge">merge</option><option value="replace">replace</option></select>`, { slim: true })}
      ${btn("Import & apply", { kind: "primary", onclick: "applyBind(this)" })}
      ${btn("DNSSEC on", { onclick: "applyDnssec(true, this)" })}
      ${btn("DNSSEC off", { onclick: "applyDnssec(false, this)" })}
      ${btn("Refresh zone status", { kind: "ghost", onclick: "pollZone(this)" })}
    </div>`,
    { title: t.dns },
  )}
</section>

<section id="tab-holders" hidden>
  ${card(
    `${tableWrap("holderTable")}
    <h3 id="holderFormTitle">${t.newHolder}</h3>
    <div class="form-grid">
      ${field("Label", `<input id="holderLabel" placeholder="personal" autocomplete="off">`, { hint: "unique per account" })}
      ${field("First name", `<input id="holderFirst" autocomplete="given-name">`)}
      ${field("Last name", `<input id="holderLast" autocomplete="family-name">`)}
      ${field("Email", `<input id="holderEmail" type="email" autocomplete="email">`, { hint: "registry lifecycle mail goes here" })}
      ${field("Country", `<input id="holderCountry" maxlength="2" placeholder="US" style="text-transform:uppercase">`, { slim: true, hint: "ISO 3166" })}
      ${field("City", `<input id="holderCity" autocomplete="address-level2">`)}
      ${field("Address", `<input id="holderAddr" autocomplete="street-address">`, { wide: true })}
    </div>
    <div class="form-actions">
      ${btn(t.save, { kind: "primary", id: "holderSaveBtn", onclick: "saveHolder(this)" })}
      ${btn(t.cancel, { kind: "ghost", id: "holderCancelBtn", onclick: "resetHolderForm()", hidden: true })}
    </div>`,
    { title: t.holders, sub: "WHOIS contact profiles attached to your domains. Keep data accurate — verification reminders go to the holder mailbox." },
  )}
</section>

<section id="tab-transfers" hidden>
  ${card(
    `<div class="form-row">
      ${field(t.myDomains, `<select id="txDomain"></select>`, { forId: "txDomain" })}
      ${btn("Generate code", { kind: "primary", onclick: "createTransfer(this)" })}
      ${btn("Cancel pending transfer", { kind: "ghost", onclick: "cancelTransfer(this)" })}
    </div>
    <div class="banner info" id="txCode" aria-live="polite"></div>`,
    { title: t.transferOut, sub: "One-time code, shown once, valid 7 days. Transfers are free of points." },
  )}
  ${card(
    `<div class="form-row">
      ${field("Domain", `<input id="txInFqdn" placeholder="myname.etld" class="mono" spellcheck="false">`)}
      ${field("Transfer code", `<input id="txInCode" class="mono" spellcheck="false">`)}
      ${field(t.holderLabel, `<select id="txInHolder"></select>`)}
      ${btn("Confirm", { kind: "primary", onclick: "confirmTransfer(this)" })}
    </div>`,
    { title: t.transferIn, sub: "Ownership moves immediately; the registry WHOIS contact is rebound in the same flow." },
  )}
</section>

<section id="tab-account" hidden>
  ${card(
    `${tableWrap("pointsTable")}
    <div class="form-actions">${btn("Load more", { kind: "ghost", onclick: "loadPoints(this)" })}</div>`,
    { title: `${t.points} ${t.pointsHistory}`.replace(t.points + " ", t.points + " · ") },
  )}
  ${card(`<div id="inviteBox" class="muted" aria-live="polite"></div>`, { title: t.invites })}
  ${card(
    `${tableWrap("sessionTable")}
    <div class="form-actions">${btn("Sign out everywhere", { kind: "danger", onclick: "revokeAll(this)" })}</div>`,
    { title: t.sessions },
  )}
  ${card(
    `${tableWrap("bindingTable")}
    <div class="form-actions">${d.providers.map((p) => btn(`Link ${esc(p)}`, { onclick: `location.href='/auth/${esc(p)}/link'` })).join(" ")}</div>`,
    { title: t.linkedSignIn },
  )}
  ${card(
    `<p class="muted">Decommission anonymizes the account and revokes every session. Only possible while you hold zero domains. This cannot be undone.</p>
    <div class="form-actions">${btn("Decommission account", { kind: "danger", onclick: "decommission(this)" })}</div>`,
    { title: t.dangerZone, danger: true },
  )}
</section>

<script>
${CLIENT_KIT}
let domains = []; let holders = []; let pointsCursor = null; let holderEditId = null;
const T = { renew: '${esc(t.renew)}', release: '${esc(t.release)}', transfer: '${esc(t.transfers)}', status: '${esc(t.status)}', expires: '${esc(t.expires)}', loading: '${esc(t.loading)}', empty: '${esc(t.empty)}', cancel: '${esc(t.cancel)}', save: '${esc(t.save)}' };

function tab(name) {
  for (const s of document.querySelectorAll('section[id^=tab-]')) s.hidden = s.id !== 'tab-' + name;
  for (const b of document.querySelectorAll('.tab')) {
    const on = b.dataset.tab === name;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (history.replaceState) history.replaceState(null, '', '#' + name);
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));

function fillDomainSelects() {
  const live = domains.filter((x) => x.status !== 'released');
  for (const id of ['dnsDomain', 'txDomain']) {
    const sel = document.getElementById(id); clear(sel);
    if (!live.length) { sel.appendChild(el('option', '—')); sel.disabled = true; }
    else { sel.disabled = false; for (const d of live) sel.appendChild(el('option', d.fqdn)); }
  }
}
function holderOptions(sel) {
  clear(sel);
  for (const h of holders) { const o = el('option', h.label + ' <' + h.email + '>'); o.value = h.id; sel.appendChild(o); }
  if (!holders.length) sel.appendChild(el('option', 'create a holder first'));
}

async function loadAll() {
  try {
    const me = await api('GET', '/api/me');
    document.getElementById('statBalance').textContent = me.balance;
    const dl = await api('GET', '/api/me/domains?limit=100');
    domains = dl.items;
    document.getElementById('statDomains').textContent = domains.filter((x) => x.status !== 'released').length;
    holders = await api('GET', '/api/me/holders').then((x) => x.holders);
    fillDomainSelects(); renderDomains(); renderHolders(); holderOptions(document.getElementById('regHolder')); holderOptions(document.getElementById('txInHolder'));
    loadSessions(); loadBindings(); loadInvites(); loadPoints();
  } catch (e) { showErr(e); }
}

/* ------------------------------ domains ------------------------------ */
function statusBadge(s) {
  const span = el('span', s);
  if (s === 'active') span.className = 'badge-ok';
  else if (s === 'banned' || s === 'suspended' || s === 'expired') span.className = 'badge-bad';
  else span.className = 'muted';
  return span;
}
function renderDomains() {
  const tb = document.getElementById('domainTable');
  const cols = ['fqdn', T.status, T.expires, ''];
  if (!domains.length) { emptyRow(tb, cols, T.empty); return; }
  clear(tb); tb.appendChild(head(cols));
  for (const d of domains) {
    const renew = el('button', T.renew, { class: 'sm' }); renew.onclick = (ev) => doRenew(d.fqdn, ev.target);
    const rel = el('button', T.release, { class: 'sm danger' }); rel.onclick = (ev) => doRelease(d.fqdn, ev.target);
    const trf = el('button', T.transfer, { class: 'sm ghost' }); trf.onclick = () => tab('transfers');
    const manage = el('button', 'DNS', { class: 'sm ghost' }); manage.onclick = () => { tab('dns'); document.getElementById('dnsDomain').value = d.fqdn; loadDns(); };
    const tr = row([d.fqdn, '', '', '']);
    tr.children[1].appendChild(statusBadge(d.status));
    tr.children[2].textContent = fmtDate(d.expiresAt);
    const act = el('td'); act.className = 'actions';
    act.appendChild(renew); act.appendChild(rel); act.appendChild(trf); act.appendChild(manage);
    tr.replaceChild(act, tr.children[3]);
    tb.appendChild(tr);
  }
}

async function registerDomain(btnEl) {
  const label = document.getElementById('regLabel').value.trim().toLowerCase();
  const suffix = document.getElementById('regSuffix').value;
  const years = Number(document.getElementById('regYears').value);
  const holderId = document.getElementById('regHolder').value;
  const banner = document.getElementById('regResult');
  banner.className = 'banner';
  const fail = (msg) => { banner.className = 'banner err show'; banner.textContent = msg; };
  if (!label) return fail('enter a name first (a–z, 0-9, hyphen)');
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label) || label.length > 63) return fail('invalid label: letters, digits and inner hyphens only, max 63 chars');
  if (!years || years < 1 || years > 10) return fail('years must be 1–10');
  if (!holderId) return fail('create a holder profile first (Holders tab)');
  busy(btnEl, true);
  try {
    const chk = await api('POST', '/api/public/availability', { query: label, suffix: suffix });
    if (!chk.available) {
      const proceed = await uiConfirm(chk.fqdnUnicode, (chk.reason ?? 'taken') + ' — register anyway?', { danger: true, okLabel: 'Register anyway' });
      if (!proceed) return;
    }
    await api('POST', '/api/me/domains', { label: label, suffix: suffix, years: years, holderId: holderId });
    banner.className = 'banner ok show'; banner.textContent = chk.fqdnUnicode + ' registered ✓';
    toast('registered ' + chk.fqdnUnicode);
    setTimeout(refresh, 900);
  } catch (e) {
    fail((e.code || 'error') + (e.message ? ' — ' + e.message : ''));
  } finally { busy(btnEl, false); }
}

async function doRenew(fqdn, btnEl) {
  const months = await uiPrompt('Renew ' + fqdn, { message: 'How many months (1–36)?', placeholder: '12', value: '12', type: 'number', okLabel: T.renew });
  if (months === null) return;
  const m = Math.floor(Number(months));
  if (!m || m < 1 || m > 36) { toast('months must be 1–36', 'err'); return; }
  busy(btnEl, true);
  try { await api('POST', '/api/me/domains/renew', { fqdn: fqdn, months: m }); toast(fqdn + ' renewed +' + m + 'mo'); refresh(); }
  catch (e) { showErr(e); busy(btnEl, false); }
}
async function doRelease(fqdn, btnEl) {
  const ok = await uiConfirm('Release ' + fqdn + '?', 'The name is soft-deleted at the registry and nobody can re-register it for 365 days.', { danger: true, okLabel: T.release });
  if (!ok) return;
  busy(btnEl, true);
  try { await api('POST', '/api/me/domains/release', { fqdn: fqdn }); refresh(); }
  catch (e) { showErr(e); busy(btnEl, false); }
}

/* -------------------------------- dns -------------------------------- */
const REC_HINTS = { A: '203.0.113.10', AAAA: '2001:db8::1', CNAME: 'target.example.net', MX: '10 mail.example.net', TXT: '"v=spf1 include:example.net"', SRV: 'priority weight port target', CAA: '0 issue "letsencrypt.org"', PTR: 'host.example.net', NS: 'ns1.example.net' };
function recTypeChanged() { document.getElementById('recContent').placeholder = REC_HINTS[document.getElementById('recType').value] || 'content'; }

async function loadDns(btnEl) {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) { toast('no domain selected', 'err'); return; }
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('recordTable');
  const cols = ['', 'type', 'name', 'content', 'ttl', 'state', ''];
  loadingRow(tb, cols);
  try {
    const records = await api('GET', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records').then((x) => x.records);
    const meta = await api('GET', '/api/me/domains/' + encodeURIComponent(fqdn) + '/zone-status');
    document.getElementById('zoneMeta').textContent = 'zone: ' + meta.syncStatus + (meta.suspended ? ' · suspended' : '') + (meta.dnssec ? ' · dnssec' : '');
    clear(tb); tb.appendChild(head(cols));
    if (!records.length) { emptyRow(tb, cols, T.empty); return; }
    for (const r of records) {
      const tr = el('tr');
      const tdCb = el('td'); const cb = el('input'); cb.type = 'checkbox'; cb.value = r.id; cb.className = 'rec-cb'; cb.setAttribute('aria-label', 'select ' + r.type + ' ' + r.name); tdCb.appendChild(cb); tr.appendChild(tdCb);
      tr.appendChild(el('td', r.type)); tr.appendChild(el('td', r.name)); tr.appendChild(el('td', r.content)); tr.appendChild(el('td', r.ttl));
      const st = el('td', r.disabled ? 'disabled' : 'active'); if (!r.disabled) st.className = 'muted'; tr.appendChild(st);
      const tdAct = el('td'); tdAct.className = 'actions';
      const toggle = el('button', r.disabled ? 'enable' : 'disable', { class: 'sm' }); toggle.onclick = () => updateRecord(fqdn, r.id, { disabled: !r.disabled });
      const del = el('button', 'delete', { class: 'sm danger' }); del.onclick = (ev) => deleteRecord(fqdn, r.id, ev.target);
      tdAct.appendChild(toggle); tdAct.appendChild(del); tr.appendChild(tdAct);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}
function selectedIds() { return Array.from(document.querySelectorAll('.rec-cb:checked')).map((c) => c.value); }
async function addRecord(btnEl) {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) { toast('load a domain first', 'err'); return; }
  const name = document.getElementById('recName').value.trim();
  const content = document.getElementById('recContent').value.trim();
  const ttl = Number(document.getElementById('recTtl').value);
  if (!name) { toast('record name required', 'err'); return; }
  if (!content) { toast('record content required', 'err'); return; }
  if (!ttl || ttl < 60) { toast('ttl must be ≥ 60 seconds', 'err'); return; }
  busy(btnEl, true);
  try { await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records', { type: document.getElementById('recType').value, name: name, content: content, ttl: ttl }); toast('record added'); loadDns(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function updateRecord(fqdn, id, patch) {
  try { await api('PATCH', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/' + id, patch); loadDns(); } catch (e) { showErr(e); }
}
async function deleteRecord(fqdn, id, btnEl) {
  const ok = await uiConfirm('Delete record?', 'This change is applied to the zone on the next converge.', { danger: true, okLabel: 'Delete' });
  if (!ok) return;
  busy(btnEl, true);
  try { await api('DELETE', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/' + id); loadDns(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function bulkRecords(action, btnEl) {
  const fqdn = document.getElementById('dnsDomain').value; const ids = selectedIds();
  if (!fqdn || ids.length === 0) { toast('select records first', 'err'); return; }
  if (action === 'delete') {
    const ok = await uiConfirm('Delete ' + ids.length + ' record(s)?', 'Deleted records are removed from the zone.', { danger: true, okLabel: 'Delete' });
    if (!ok) return;
  }
  busy(btnEl, true);
  try { await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/bulk', { action: action, ids: ids }); loadDns(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function applyBind(btnEl) {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) { toast('load a domain first', 'err'); return; }
  const text = document.getElementById('bindText').value;
  if (!text.trim()) { toast('paste BIND-lite lines first', 'err'); return; }
  busy(btnEl, true);
  try {
    const r = await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/apply', { mode: document.getElementById('bindMode').value, bindLite: text });
    if (r.errors && r.errors.length) uiAlert('Import finished with errors', r.errors.map((e) => 'line ' + e.line + ': ' + e.message).join('\\n'));
    else uiAlert('Import applied', r.applied + ' record(s) applied.');
    loadDns();
  } catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function applyDnssec(on, btnEl) {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) { toast('load a domain first', 'err'); return; }
  busy(btnEl, true);
  try { await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/dnssec', { enabled: on }); toast('dnssec ' + (on ? 'enabled' : 'disabled')); loadDns(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function pollZone(btnEl) {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) return;
  busy(btnEl, true);
  try { const r = await api('GET', '/api/me/domains/' + encodeURIComponent(fqdn) + '/zone-status'); toast('zone ' + r.syncStatus + (r.suspended ? ' · suspended' : '')); loadDns(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
function exportZone() {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) { toast('load a domain first', 'err'); return; }
  location.href = '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/export';
}

/* ------------------------------ holders ------------------------------ */
function renderHolders() {
  const tb = document.getElementById('holderTable');
  const cols = ['label', 'name', 'email', 'country', 'default', ''];
  if (!holders.length) { emptyRow(tb, cols, T.empty); return; }
  clear(tb); tb.appendChild(head(cols));
  for (const h of holders) {
    const tr = row([h.label, h.firstName + ' ' + h.lastName, h.email, h.country, h.isDefault ? '✓' : '']);
    const act = el('td'); act.className = 'actions';
    const edit = el('button', 'edit', { class: 'sm' });
    edit.onclick = () => {
      holderEditId = h.id;
      document.getElementById('holderFormTitle').textContent = '${esc(t.editHolder)}: ' + h.label;
      document.getElementById('holderLabel').value = h.label;
      document.getElementById('holderFirst').value = h.firstName;
      document.getElementById('holderLast').value = h.lastName;
      document.getElementById('holderEmail').value = h.email;
      document.getElementById('holderCountry').value = h.country;
      document.getElementById('holderCity').value = h.city;
      document.getElementById('holderAddr').value = h.address1 ?? '';
      document.getElementById('holderCancelBtn').hidden = false;
      document.getElementById('holderFormTitle').scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const def = el('button', 'set default', { class: 'sm ghost' });
    def.onclick = async (ev) => { busy(ev.target, true); try { await api('POST', '/api/me/holders/' + h.id + '/default'); refresh(); } catch (e) { showErr(e); busy(ev.target, false); } };
    const del = el('button', 'delete', { class: 'sm danger' });
    del.onclick = async (ev) => {
      const ok = await uiConfirm('Delete holder ' + h.label + '?', 'Holders attached to domains cannot be deleted.', { danger: true, okLabel: 'Delete' });
      if (!ok) return;
      busy(ev.target, true);
      try { await api('DELETE', '/api/me/holders/' + h.id); refresh(); } catch (e) { showErr(e); busy(ev.target, false); }
    };
    act.appendChild(edit); act.appendChild(def); act.appendChild(del);
    tr.appendChild(act);
    tb.appendChild(tr);
  }
}
function resetHolderForm() {
  holderEditId = null;
  document.getElementById('holderFormTitle').textContent = '${esc(t.newHolder)}';
  for (const id of ['holderLabel', 'holderFirst', 'holderLast', 'holderEmail', 'holderCountry', 'holderCity', 'holderAddr']) document.getElementById(id).value = '';
  document.getElementById('holderCancelBtn').hidden = true;
}
async function saveHolder(btnEl) {
  const g = (id) => document.getElementById(id).value.trim();
  const body = { label: g('holderLabel'), firstName: g('holderFirst'), lastName: g('holderLast'), email: g('holderEmail'), country: g('holderCountry').toUpperCase(), city: g('holderCity'), address1: g('holderAddr') || undefined };
  if (!body.label || !body.firstName || !body.lastName || !body.email || !body.country || !body.city) { toast('all fields except address are required', 'err'); return; }
  busy(btnEl, true);
  try {
    if (holderEditId) await api('PATCH', '/api/me/holders/' + holderEditId, body);
    else await api('POST', '/api/me/holders', body);
    toast(holderEditId ? 'holder updated' : 'holder created');
    refresh();
  } catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}

/* ------------------------------ transfers ------------------------------ */
async function createTransfer(btnEl) {
  const fqdn = document.getElementById('txDomain').value; if (!fqdn || !document.getElementById('txDomain').options.length || document.getElementById('txDomain').disabled) { toast('no transferable domain', 'err'); return; }
  busy(btnEl, true);
  try {
    const r = await api('POST', '/api/me/transfers', { fqdn: fqdn });
    const box = document.getElementById('txCode'); box.className = 'banner info show';
    clear(box);
    box.appendChild(el('span', 'transfer code (shown once, 7 days): '));
    const chip = el('code', r.code); chip.className = 'chip'; box.appendChild(chip);
    const cp = el('button', '${esc(t.copy)}', { class: 'sm' }); cp.onclick = () => copyText(r.code);
    box.appendChild(document.createTextNode(' ')); box.appendChild(cp);
  } catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function cancelTransfer(btnEl) {
  const fqdn = document.getElementById('txDomain').value; if (!fqdn) { toast('no domain selected', 'err'); return; }
  const ok = await uiConfirm('Cancel pending transfer?', 'The generated code stops working immediately.', { danger: true, okLabel: 'Cancel transfer' });
  if (!ok) return;
  busy(btnEl, true);
  try { await api('POST', '/api/me/transfers/cancel', { fqdn: fqdn }); toast('transfer cancelled'); const box = document.getElementById('txCode'); box.className = 'banner'; box.textContent = ''; }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function confirmTransfer(btnEl) {
  const body = { fqdn: document.getElementById('txInFqdn').value.trim(), code: document.getElementById('txInCode').value.trim(), holderId: document.getElementById('txInHolder').value };
  if (!body.fqdn || !body.code) { toast('domain and code are required', 'err'); return; }
  if (!body.holderId) { toast('create a holder profile first', 'err'); return; }
  busy(btnEl, true);
  try { await api('POST', '/api/me/transfers/confirm', body); await uiAlert('Transfer confirmed', body.fqdn + ' is now yours.'); refresh(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}

/* ------------------------------- account ------------------------------- */
async function loadPoints(btnEl) {
  const tb = document.getElementById('pointsTable');
  const cols = ['time', 'delta', 'reason', 'ref'];
  try {
    const q = pointsCursor ? '?cursor=' + encodeURIComponent(pointsCursor) : '';
    const r = await api('GET', '/api/me/points/history' + q);
    if (!pointsCursor) {
      clear(tb); tb.appendChild(head(cols));
      if (!r.items.length) { emptyRow(tb, cols, T.empty); pointsCursor = r.nextCursor; return; }
    }
    for (const p of r.items) {
      const tr = row([fmtDateTime(p.createdAt), p.delta, p.reason, p.ref ?? '']);
      const deltaTd = tr.children[1];
      if (p.delta > 0) deltaTd.style.color = 'var(--color-ok)';
      else if (p.delta < 0) deltaTd.style.color = 'var(--color-danger)';
      tb.appendChild(tr);
    }
    pointsCursor = r.nextCursor;
    if (btnEl && !pointsCursor) { btnEl.textContent = 'no more entries'; btnEl.disabled = true; }
  } catch (e) { showErr(e); }
}
async function loadInvites() {
  try {
    const r = await api('GET', '/api/me/invites');
    const box = document.getElementById('inviteBox'); clear(box);
    box.appendChild(el('div', 'invite codes generated: ' + r.generated + ' · signups via your codes: ' + r.used));
  } catch (e) { const box = document.getElementById('inviteBox'); clear(box); box.textContent = 'invite stats unavailable'; }
}
async function loadSessions() {
  const tb = document.getElementById('sessionTable');
  const cols = ['created', 'last seen', 'expires', ''];
  try {
    const r = await api('GET', '/api/me/sessions').then((x) => x.sessions);
    if (!r.length) { emptyRow(tb, cols, T.empty); return; }
    clear(tb); tb.appendChild(head(cols));
    for (const s of r) {
      const btnEl = el('button', 'revoke', { class: 'sm danger' });
      btnEl.onclick = async (ev) => { busy(ev.target, true); try { await api('POST', '/api/me/sessions/' + s.id + '/revoke'); loadSessions(); } catch (e) { showErr(e); busy(ev.target, false); } };
      const tr = row([fmtDateTime(s.createdAt), fmtDateTime(s.lastSeen), fmtDate(s.expiresAt)]);
      const act = el('td'); act.className = 'actions'; act.appendChild(btnEl);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); }
}
async function revokeAll(btnEl) {
  const ok = await uiConfirm('Sign out everywhere?', 'All sessions on all devices are revoked — including this one.', { danger: true, okLabel: 'Revoke all' });
  if (!ok) return;
  busy(btnEl, true);
  try { await api('POST', '/api/me/sessions/revoke-all'); location.href = '/'; }
  catch (e) { showErr(e); busy(btnEl, false); }
}
async function loadBindings() {
  const tb = document.getElementById('bindingTable');
  const cols = ['provider', 'email at provider', 'linked at', ''];
  try {
    const r = await api('GET', '/api/me/bindings').then((x) => x.bindings);
    if (!r.length) { emptyRow(tb, cols, 'link a provider below'); return; }
    clear(tb); tb.appendChild(head(cols));
    for (const b of r) {
      const btnEl = el('button', 'unlink', { class: 'sm danger' });
      btnEl.onclick = async (ev) => {
        const ok = await uiConfirm('Unlink ' + b.provider + '?', 'Make sure another sign-in method remains linked — otherwise you could be locked out.', { danger: true, okLabel: 'Unlink' });
        if (!ok) return;
        busy(ev.target, true);
        try { await api('POST', '/api/me/bindings/unlink', { bindingId: b.id }); loadBindings(); } catch (e) { showErr(e); busy(ev.target, false); }
      };
      const tr = row([b.provider, b.emailAtProvider, fmtDate(b.createdAt)]);
      const act = el('td'); act.className = 'actions'; act.appendChild(btnEl);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); }
}
async function decommission(btnEl) {
  const ok1 = await uiConfirm('Decommission this account?', 'Data is anonymized and every session is revoked. This cannot be undone.', { danger: true, okLabel: 'Continue' });
  if (!ok1) return;
  const ok2 = await uiConfirm('Final confirmation', 'Type-in-free double confirmation: the account is anonymized permanently.', { danger: true, okLabel: 'Decommission forever' });
  if (!ok2) return;
  busy(btnEl, true);
  try { await api('POST', '/api/me/decommission', { confirm: true }); location.href = '/'; }
  catch (e) { showErr(e); busy(btnEl, false); }
}

loadAll();
const initialTab = (location.hash || '#domains').slice(1);
tab(['domains', 'dns', 'holders', 'transfers', 'account'].includes(initialTab) ? initialTab : 'domains');
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav, title: t.dashboard });
}
