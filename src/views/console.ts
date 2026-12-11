/**
 * src/views/console.ts — user-facing SSR shells: login page + the full
 * self-service console (domains / DNS / holders / transfers / account).
 * Client JS is DOM-built only (createElement + textContent) — user data is
 * never interpolated into HTML strings, so XSS-by-construction is impossible.
 * All mutations go through the JSON API with zod-validated payloads.
 */

import { esc, layout, type Locale, type Dict } from "../ui";
import type { SessionUser } from "../core/kernel";

/** Shared client bootstrap: envelope-aware fetch + DOM helpers. */
const CLIENT_CORE = `
async function api(method, path, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const res = await fetch(path, opt);
  let j; try { j = await res.json(); } catch (e) { throw { code: 'bad_response', message: 'HTTP ' + res.status }; }
  if (!j.ok) throw j.error;
  return j.data;
}
function el(tag, text, attrs) {
  const n = document.createElement(tag);
  if (text !== null && text !== undefined) n.textContent = String(text);
  if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
function row(cells) { const tr = el('tr'); for (const c of cells) { const td = el('td'); if (c && c.nodeType) td.appendChild(c); else if (c !== undefined) td.textContent = c === null ? '—' : c; tr.appendChild(td); } return tr; }
function fmtDate(ms) { return ms ? new Date(ms).toISOString().slice(0, 10) : '—'; }
function showErr(e) { alert((e && e.code ? e.code : 'error') + (e && e.message ? ': ' + e.message : '')); }
function refresh() { location.reload(); }
`;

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
  const buttons = d.providers
    .map((p) => `<button onclick="go('${p}')" style="margin-right:10px">Continue with ${esc(p[0]!.toUpperCase() + p.slice(1))}</button>`)
    .join("");
  const turnstile = d.turnstileSiteKey
    ? `<div class="cf-turnstile" data-sitekey="${esc(d.turnstileSiteKey)}" data-theme="auto"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`
    : "";
  const errLine = d.error ? `<p class="badge-bad">${esc(d.error)}</p>` : "";
  const body = `<h1>${esc(t.signIn)}</h1>
<div class="card">
  ${errLine}
  <p><label>invite code (new accounts)</label><br><input id="invite" value="${esc(d.invite)}" placeholder="XXXX-XXXX"></p>
  <p>${buttons || '<span class="badge-bad">no OAuth provider configured</span>'}</p>
  ${turnstile}
  <p class="muted">New accounts require an invite code. Your WHOIS lifecycle mail is sent by the registry to the holder mailbox — the portal sends none.</p>
</div>
<script>
${CLIENT_CORE}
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
  return layout({ brand: d.brand, locale: d.locale, body, nav: `<a href="/">${esc(d.brand)}</a>` });
}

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
  const suffixOptions = d.suffixes.filter((s) => s.enabled).map((s) => `<option value="${esc(s.etld)}">${esc(s.etld)}${s.price1 !== null ? ` — ${s.price1} pts/yr` : ""}</option>`).join("");
  const tabs = ["domains", "dns", "holders", "transfers", "account"];
  const tabLabels: Record<string, string> = { domains: t.myDomains, dns: t.dns, holders: t.holders, transfers: t.transfers, account: "Account" };
  const adminLink = d.isAdmin ? `<a href="/admin" style="color:var(--link);margin-right:10px">Admin console</a>` : "";
  const nav = `<a href="/">${esc(d.brand)}</a><a href="/pricing">Pricing</a>${adminLink}<form method="post" action="/api/auth/signout" style="display:inline"><button class="btn">${esc(t.signOut)}</button></form>`;

  const body = `
<div class="stats"><div class="stat"><b id="statBalance">${d.balance}</b>${esc(t.points)} ${esc(t.balance)}</div><div class="stat"><b id="statDomains">…</b>${esc(t.myDomains)}</div><div class="stat"><b>${esc(d.user.email)}</b>${esc(d.user.role)}</div></div>
<div id="tabs">${tabs.map((x) => `<button class="tab" data-tab="${x}">${esc(tabLabels[x] ?? x)}</button>`).join(" ")}</div>

<section id="tab-domains">
  <div class="card"><h2>${esc(t.register)}</h2>
    <div class="stats">
      <input id="regLabel" placeholder="myname" style="flex:1">
      <select id="regSuffix">${suffixOptions}</select>
      <input id="regYears" type="number" value="1" min="1" max="10" style="width:70px">
      <select id="regHolder"></select>
      <button onclick="registerDomain()">Register</button>
    </div>
    <p id="regResult" class="muted"></p>
  </div>
  <div class="card"><h2>${esc(t.myDomains)}</h2><table id="domainTable"></table></div>
</section>

<section id="tab-dns" style="display:none">
  <div class="card"><h2>${esc(t.dns)}</h2>
    <p><select id="dnsDomain"></select> <button onclick="loadDns()">Load</button>
    <span id="zoneMeta" class="muted"></span>
    <a id="zoneExport" class="muted" href="#" style="margin-left:10px">export zone file</a></p>
    <table id="recordTable"></table>
    <p>
      <button onclick="bulkRecords('enable')">Enable selected</button>
      <button onclick="bulkRecords('disable')">Disable selected</button>
      <button onclick="bulkRecords('delete')">Delete selected</button>
    </p>
    <h3>Add record</h3>
    <div class="stats">
      <select id="recType"><option>A</option><option>AAAA</option><option>CNAME</option><option>MX</option><option>TXT</option><option>SRV</option><option>CAA</option><option>PTR</option><option>NS</option></select>
      <input id="recName" placeholder="www or @" style="width:180px">
      <input id="recContent" placeholder="content" style="flex:1">
      <input id="recTtl" type="number" value="3600" style="width:90px">
      <button onclick="addRecord()">Add</button>
    </div>
    <h3>BIND-lite batch import</h3>
    <textarea id="bindText" rows="4" style="width:100%" placeholder="www 600 IN A 1.2.3.4&#10;@ MX 10 mail.example.net"></textarea>
    <p><select id="bindMode"><option value="merge">merge</option><option value="replace">replace</option></select>
    <button onclick="applyBind()">Import &amp; apply</button>
    <button onclick="applyDnssec(true)">DNSSEC on</button>
    <button onclick="applyDnssec(false)">DNSSEC off</button>
    <button onclick="pollZone()">Refresh zone status</button></p>
  </div>
</section>

<section id="tab-holders" style="display:none">
  <div class="card"><h2>${esc(t.holders)}</h2><table id="holderTable"></table>
    <h3 id="holderFormTitle">New holder</h3>
    <div class="stats">
      <input id="holderLabel" placeholder="label" style="width:120px">
      <input id="holderFirst" placeholder="first name" style="width:120px">
      <input id="holderLast" placeholder="last name" style="width:120px">
      <input id="holderEmail" placeholder="email" style="width:200px">
      <input id="holderCountry" placeholder="US" maxlength="2" style="width:60px">
      <input id="holderCity" placeholder="city" style="width:120px">
      <input id="holderAddr" placeholder="address" style="flex:1">
      <button onclick="saveHolder()">Save</button>
    </div>
  </div>
</section>

<section id="tab-transfers" style="display:none">
  <div class="card"><h2>Transfer out</h2>
    <div class="stats"><select id="txDomain"></select><button onclick="createTransfer()">Generate code</button></div>
    <p id="txCode" class="muted"></p>
    <p><button onclick="cancelTransfer()">Cancel pending transfer</button></p>
  </div>
  <div class="card"><h2>Transfer in</h2>
    <div class="stats">
      <input id="txInFqdn" placeholder="fqdn" style="width:220px">
      <input id="txInCode" placeholder="transfer code" style="width:160px">
      <select id="txInHolder"></select>
      <button onclick="confirmTransfer()">Confirm</button>
    </div>
  </div>
</section>

<section id="tab-account" style="display:none">
  <div class="card"><h2>${esc(t.points)} history</h2><table id="pointsTable"></table><p><button onclick="loadPoints()">Load more</button></p></div>
  <div class="card"><h2>${esc(t.invites)}</h2><div id="inviteBox" class="muted"></div></div>
  <div class="card"><h2>Sessions</h2><table id="sessionTable"></table><p><button onclick="revokeAll()">Sign out everywhere</button></p></div>
  <div class="card"><h2>Linked sign-in methods</h2><table id="bindingTable"></table>
    <p>${d.providers.map((p) => `<button onclick="location.href='/auth/${esc(p)}/link'">Link ${esc(p)}</button>`).join(" ")}</p></div>
  <div class="card"><h2>Danger zone</h2>
    <p class="muted">Decommission anonymizes the account (only possible with zero domains held).</p>
    <button style="background:var(--danger)" onclick="decommission()">Decommission account</button>
  </div>
</section>

<script>
${CLIENT_CORE}
let domains = []; let holders = []; let pointsCursor = null; let holderEditId = null;

function tab(name) {
  for (const s of document.querySelectorAll('section[id^=tab-]')) s.style.display = s.id === 'tab-' + name ? '' : 'none';
  for (const b of document.querySelectorAll('.tab')) b.style.background = b.dataset.tab === name ? 'var(--link)' : 'var(--primary)';
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));

function fillDomainSelects() {
  for (const id of ['dnsDomain', 'txDomain']) {
    const sel = document.getElementById(id); clear(sel);
    for (const d of domains.filter((x) => x.status !== 'released')) sel.appendChild(el('option', d.fqdn));
  }
}
function holderOptions(sel) {
  clear(sel);
  for (const h of holders) { const o = el('option', h.label + ' <' + h.email + '>'); o.value = h.id; sel.appendChild(o); }
}

async function loadAll() {
  try {
    const me = await api('GET', '/api/me');
    document.getElementById('statBalance').textContent = me.balance;
    const dl = await api('GET', '/api/me/domains?limit=100');
    domains = dl.items;
    document.getElementById('statDomains').textContent = domains.filter((x) => x.status !== 'released').length;
    holders = await api('GET', '/api/me/holders').then((x) => x.holders);
    fillDomainSelects(); renderDomains(); renderHolders(); loadSessions(); loadBindings(); loadInvites(); holderOptions(document.getElementById('regHolder')); holderOptions(document.getElementById('txInHolder'));
  } catch (e) { showErr(e); }
}

function renderDomains() {
  const tb = document.getElementById('domainTable'); clear(tb);
  tb.appendChild(row(['fqdn', '${esc(t.status)}', '${esc(t.expires)}', '']));
  for (const d of domains) {
    const renew = el('button', '${esc(t.renew)}'); renew.onclick = () => doRenew(d.fqdn);
    const rel = el('button', '${esc(t.release)}'); rel.onclick = () => doRelease(d.fqdn);
    const trf = el('button', '${esc(t.transfers)}'); trf.onclick = () => { tab('transfers'); };
    const manage = el('button', 'DNS'); manage.onclick = () => { tab('dns'); document.getElementById('dnsDomain').value = d.fqdn; loadDns(); };
    tb.appendChild(row([d.fqdn, d.status, fmtDate(d.expiresAt)]));
    const act = tb.lastChild.lastChild; act.appendChild(renew); act.appendChild(document.createTextNode(' ')); act.appendChild(rel); act.appendChild(document.createTextNode(' ')); act.appendChild(trf); act.appendChild(document.createTextNode(' ')); act.appendChild(manage);
  }
}

async function registerDomain() {
  const payload = { label: document.getElementById('regLabel').value.trim(), suffix: document.getElementById('regSuffix').value, years: Number(document.getElementById('regYears').value), holderId: document.getElementById('regHolder').value };
  try {
    const r = await api('POST', '/api/public/availability', { query: payload.label, suffix: payload.suffix });
    if (!r.available && !confirm(r.fqdnUnicode + ' is ' + (r.reason ?? 'taken') + ' — continue anyway?')) return;
    await api('POST', '/api/me/domains', payload);
    document.getElementById('regResult').textContent = 'registered ' + payload.label + '.' + payload.suffix;
    refresh();
  } catch (e) { showErr(e); }
}
async function doRenew(fqdn) {
  const months = Number(prompt('months (1..36)', '12')); if (!months) return;
  try { await api('POST', '/api/me/domains/renew', { fqdn, months }); refresh(); } catch (e) { showErr(e); }
}
async function doRelease(fqdn) {
  if (!confirm('Release ' + fqdn + '? Nobody can re-register it for 365 days.')) return;
  try { await api('POST', '/api/me/domains/release', { fqdn }); refresh(); } catch (e) { showErr(e); }
}

/* --------------------------------- DNS --------------------------------- */
async function loadDns() {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) return;
  try {
    const records = await api('GET', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records').then((x) => x.records);
    const meta = await api('GET', '/api/me/domains/' + encodeURIComponent(fqdn) + '/zone-status');
    document.getElementById('zoneMeta').textContent = ' zone: ' + meta.syncStatus + (meta.suspended ? ' (suspended)' : '');
    document.getElementById('zoneExport').href = '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/export';
    const tb = document.getElementById('recordTable'); clear(tb);
    const head = el('tr'); head.appendChild(el('th', '')); for (const h of ['type', 'name', 'content', 'ttl', 'state']) head.appendChild(el('th', h)); tb.appendChild(head);
    for (const r of records) {
      const tr = el('tr');
      const cb = el('input'); cb.type = 'checkbox'; cb.value = r.id; cb.className = 'rec-cb';
      const tdCb = el('td'); tdCb.appendChild(cb); tr.appendChild(tdCb);
      tr.appendChild(el('td', r.type)); tr.appendChild(el('td', r.name)); tr.appendChild(el('td', r.content)); tr.appendChild(el('td', r.ttl));
      tr.appendChild(el('td', r.disabled ? 'disabled' : 'active'));
      const tdAct = el('td');
      const toggle = el('button', r.disabled ? 'enable' : 'disable'); toggle.onclick = () => updateRecord(fqdn, r.id, { disabled: !r.disabled });
      const del = el('button', 'del'); del.onclick = () => deleteRecord(fqdn, r.id);
      tdAct.appendChild(toggle); tdAct.appendChild(document.createTextNode(' ')); tdAct.appendChild(del); tr.appendChild(tdAct);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); }
}
function selectedIds() { return Array.from(document.querySelectorAll('.rec-cb:checked')).map((c) => c.value); }
async function addRecord() {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) return;
  const body = { type: document.getElementById('recType').value, name: document.getElementById('recName').value.trim(), content: document.getElementById('recContent').value.trim(), ttl: Number(document.getElementById('recTtl').value) };
  try { await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records', body); loadDns(); } catch (e) { showErr(e); }
}
async function updateRecord(fqdn, id, patch) {
  try { await api('PATCH', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/' + id, patch); loadDns(); } catch (e) { showErr(e); }
}
async function deleteRecord(fqdn, id) {
  if (!confirm('delete record?')) return;
  try { await api('DELETE', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/' + id); loadDns(); } catch (e) { showErr(e); }
}
async function bulkRecords(action) {
  const fqdn = document.getElementById('dnsDomain').value; const ids = selectedIds();
  if (!fqdn || ids.length === 0) { alert('select records first'); return; }
  if (action === 'delete' && !confirm('delete ' + ids.length + ' record(s)?')) return;
  try { await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/bulk', { action, ids }); loadDns(); } catch (e) { showErr(e); }
}
async function applyBind() {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) return;
  const body = { mode: document.getElementById('bindMode').value, bindLite: document.getElementById('bindText').value };
  try {
    const r = await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/records/apply', body);
    if (r.errors && r.errors.length) alert('import errors:\\n' + r.errors.map((e) => 'line ' + e.line + ': ' + e.message).join('\\n'));
    else alert('applied ' + r.applied + ' record(s)');
    loadDns();
  } catch (e) { showErr(e); }
}
async function applyDnssec(on) {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) return;
  try { await api('POST', '/api/me/domains/' + encodeURIComponent(fqdn) + '/dnssec', { enabled: on }); loadDns(); } catch (e) { showErr(e); }
}
async function pollZone() {
  const fqdn = document.getElementById('dnsDomain').value; if (!fqdn) return;
  try { const r = await api('GET', '/api/me/domains/' + encodeURIComponent(fqdn) + '/zone-status'); alert('zone ' + r.syncStatus + (r.suspended ? ' (suspended)' : '')); loadDns(); } catch (e) { showErr(e); }
}

/* ------------------------------- holders ------------------------------- */
function renderHolders() {
  const tb = document.getElementById('holderTable'); clear(tb);
  tb.appendChild(row(['label', 'name', 'email', 'country', 'default', '']));
  for (const h of holders) {
    const edit = el('button', 'edit'); edit.onclick = () => { holderEditId = h.id; document.getElementById('holderFormTitle').textContent = 'Edit holder ' + h.label; document.getElementById('holderLabel').value = h.label; document.getElementById('holderFirst').value = h.firstName; document.getElementById('holderLast').value = h.lastName; document.getElementById('holderEmail').value = h.email; document.getElementById('holderCountry').value = h.country; document.getElementById('holderCity').value = h.city; document.getElementById('holderAddr').value = h.address1 ?? ''; };
    const def = el('button', 'default'); def.onclick = async () => { try { await api('POST', '/api/me/holders/' + h.id + '/default'); refresh(); } catch (e) { showErr(e); } };
    const del = el('button', 'del'); del.onclick = async () => { if (!confirm('delete holder ' + h.label + '?')) return; try { await api('DELETE', '/api/me/holders/' + h.id); refresh(); } catch (e) { showErr(e); } };
    tb.appendChild(row([h.label, h.firstName + ' ' + h.lastName, h.email, h.country, h.isDefault ? 'yes' : '']));
    const act = tb.lastChild.lastChild; act.appendChild(edit); act.appendChild(document.createTextNode(' ')); act.appendChild(def); act.appendChild(document.createTextNode(' ')); act.appendChild(del);
  }
}
async function saveHolder() {
  const body = { label: document.getElementById('holderLabel').value.trim(), firstName: document.getElementById('holderFirst').value.trim(), lastName: document.getElementById('holderLast').value.trim(), email: document.getElementById('holderEmail').value.trim(), country: document.getElementById('holderCountry').value.trim(), city: document.getElementById('holderCity').value.trim(), address1: document.getElementById('holderAddr').value.trim() || undefined };
  try {
    if (holderEditId) await api('PATCH', '/api/me/holders/' + holderEditId, body);
    else await api('POST', '/api/me/holders', body);
    refresh();
  } catch (e) { showErr(e); }
}

/* ------------------------------ transfers ------------------------------ */
async function createTransfer() {
  const fqdn = document.getElementById('txDomain').value; if (!fqdn) return;
  try { const r = await api('POST', '/api/me/transfers', { fqdn }); document.getElementById('txCode').textContent = 'transfer code (shown once, 7 days): ' + r.code; } catch (e) { showErr(e); }
}
async function cancelTransfer() {
  const fqdn = document.getElementById('txDomain').value; if (!fqdn) return;
  try { await api('POST', '/api/me/transfers/cancel', { fqdn }); document.getElementById('txCode').textContent = 'transfer cancelled'; } catch (e) { showErr(e); }
}
async function confirmTransfer() {
  const body = { fqdn: document.getElementById('txInFqdn').value.trim(), code: document.getElementById('txInCode').value.trim(), holderId: document.getElementById('txInHolder').value };
  try { await api('POST', '/api/me/transfers/confirm', body); alert('transfer confirmed'); refresh(); } catch (e) { showErr(e); }
}

/* ------------------------------- account ------------------------------- */
async function loadPoints() {
  try {
    const q = pointsCursor ? '?cursor=' + encodeURIComponent(pointsCursor) : '';
    const r = await api('GET', '/api/me/points/history' + q);
    const tb = document.getElementById('pointsTable');
    if (!pointsCursor) { clear(tb); tb.appendChild(row(['time', 'delta', 'reason', 'ref'])); }
    for (const p of r.items) tb.appendChild(row([new Date(p.createdAt).toISOString().slice(0, 16), p.delta, p.reason, p.ref ?? '']));
    pointsCursor = r.nextCursor;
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
  try {
    const r = await api('GET', '/api/me/sessions').then((x) => x.sessions);
    const tb = document.getElementById('sessionTable'); clear(tb);
    tb.appendChild(row(['created', 'last seen', 'expires', '']));
    for (const s of r) {
      const btn = el('button', 'revoke'); btn.onclick = async () => { try { await api('POST', '/api/me/sessions/' + s.id + '/revoke'); loadSessions(); } catch (e) { showErr(e); } };
      tb.appendChild(row([new Date(s.createdAt).toISOString().slice(0, 16), new Date(s.lastSeen).toISOString().slice(0, 16), fmtDate(s.expiresAt)]));
      tb.lastChild.lastChild.appendChild(btn);
    }
  } catch (e) { showErr(e); }
}
async function revokeAll() {
  if (!confirm('sign out everywhere?')) return;
  try { await api('POST', '/api/me/sessions/revoke-all'); location.href = '/'; } catch (e) { showErr(e); }
}
async function loadBindings() {
  try {
    const r = await api('GET', '/api/me/bindings').then((x) => x.bindings);
    const tb = document.getElementById('bindingTable'); clear(tb);
    tb.appendChild(row(['provider', 'email at provider', 'linked at', '']));
    for (const b of r) {
      const btn = el('button', 'unlink'); btn.onclick = async () => { if (!confirm('unlink ' + b.provider + '?')) return; try { await api('POST', '/api/me/bindings/unlink', { bindingId: b.id }); loadBindings(); } catch (e) { showErr(e); } };
      tb.appendChild(row([b.provider, b.emailAtProvider, fmtDate(b.createdAt)]));
      tb.lastChild.lastChild.appendChild(btn);
    }
  } catch (e) { showErr(e); }
}
async function decommission() {
  if (!confirm('Decommission this account? Data is anonymized and sessions revoked. This cannot be undone.')) return;
  if (!confirm('Really decommission? (double confirmation)')) return;
  try { await api('POST', '/api/me/decommission', { confirm: true }); location.href = '/'; } catch (e) { showErr(e); }
}

loadAll(); tab('domains'); loadPoints();
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav });
}
