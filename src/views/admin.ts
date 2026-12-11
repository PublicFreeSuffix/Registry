/**
 * src/views/admin.ts — the admin console (SSR shell + DOM-built client app).
 * Sections mirror docs/PLAN.md §2.3: users / domains / zones / invites /
 * abuse / audit / orders / holders / suffixes (pricing + reserved labels) /
 * settings. Same XSS-by-construction discipline as views/console.ts.
 */

import { esc, layout, type Locale } from "../ui";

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
function fmtDate(ms) { return ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '—'; }
function showErr(e) { alert((e && e.code ? e.code : 'error') + (e && e.message ? ': ' + e.message : '')); }
function tableHead(cols) { const tr = el('tr'); for (const c of cols) tr.appendChild(el('th', c)); return tr; }
`;

export interface AdminSeed {
  brand: string;
  locale: Locale;
  user: { email: string; role: string };
  suffixes: { etld: string; enabled: boolean }[];
}

export function renderAdminPage(d: AdminSeed): string {
  const sections = ["users", "domains", "zones", "orders", "holders", "invites", "abuse", "audit", "suffixes", "settings"];
  const nav = `<a href="/">${esc(d.brand)}</a><a href="/dashboard">Dashboard</a><form method="post" action="/api/auth/signout" style="display:inline"><button class="btn">Sign out</button></form>`;
  const body = `
<div class="stats"><div class="stat"><b>${esc(d.user.email)}</b>${esc(d.user.role)} · admin console</div></div>
<div id="tabs">${sections.map((s) => `<button class="tab" data-tab="${s}">${s}</button>`).join(" ")}</div>

<section id="tab-users">
  <div class="card"><h2>Users</h2>
    <p><input id="userQuery" placeholder="email / name search" style="width:240px"><select id="userStatus"><option value="">any status</option><option>active</option><option>banned</option><option>deleted</option></select>
    <button onclick="loadUsers()">Search</button></p>
    <table id="userTable"></table>
  </div>
</section>

<section id="tab-domains" style="display:none">
  <div class="card"><h2>Domains</h2>
    <p><input id="domQuery" placeholder="fqdn search" style="width:240px"><select id="domStatus"><option value="">any status</option><option>active</option><option>banned</option><option>expired</option><option>suspended</option><option>released</option></select>
    <button onclick="loadDomains()">Search</button></p>
    <table id="domTable"></table>
    <h3>Manual operations</h3>
    <div class="stats"><input id="opFqdn" placeholder="fqdn" style="width:220px"><input id="opMonths" type="number" value="12" min="1" max="36" style="width:70px">
    <button onclick="adminRenew()">Renew</button><button style="background:var(--danger)" onclick="adminRelease()">Release</button>
    <button onclick="adminSuspend(true)">Suspend</button><button onclick="adminSuspend(false)">Resume</button></div>
  </div>
</section>

<section id="tab-zones" style="display:none">
  <div class="card"><h2>DNS zones</h2><table id="zoneTable"></table>
    <p><button onclick="loadZones()">Refresh</button></p>
  </div>
</section>

<section id="tab-orders" style="display:none">
  <div class="card"><h2>Orders</h2>
    <p><select id="ordKind"><option value="">any kind</option><option>register</option><option>renew</option><option>release</option></select>
    <select id="ordStatus"><option value="">any status</option><option>created</option><option>points_locked</option><option>completed</option><option>failed</option><option>refunded</option></select>
    <button onclick="loadOrders()">Filter</button></p>
    <table id="ordTable"></table>
  </div>
</section>

<section id="tab-holders" style="display:none">
  <div class="card"><h2>Holders (global)</h2>
    <p><input id="hUserId" placeholder="userId filter (optional)" style="width:240px"><button onclick="loadHolders()">Load</button></p>
    <table id="holderTable"></table>
  </div>
</section>

<section id="tab-invites" style="display:none">
  <div class="card"><h2>Invites</h2>
    <p>count <input id="invCount" type="number" value="5" min="1" max="50" style="width:60px"> max uses <input id="invMax" type="number" value="1" min="1" style="width:60px">
    <button onclick="genInvites()">Generate</button></p>
    <table id="invTable"></table>
  </div>
</section>

<section id="tab-abuse" style="display:none">
  <div class="card"><h2>Abuse reports</h2><table id="abuseTable"></table>
    <p><button onclick="loadAbuse()">Refresh</button></p>
  </div>
</section>

<section id="tab-audit" style="display:none">
  <div class="card"><h2>Audit log</h2><table id="auditTable"></table>
    <p><button onclick="loadAudit(true)">Load latest</button> <button onclick="loadAudit(false)">Load more</button></p>
  </div>
</section>

<section id="tab-suffixes" style="display:none">
  <div class="card"><h2>Suffixes</h2>
    <table id="sfxTable"></table>
    <h3>Pricing / caps for <span class="chip" id="sfxSel">—</span></h3>
    <div class="stats">
      <input id="sfxEtld" placeholder="etld" style="width:140px">
      <textarea id="sfxTiers" rows="2" style="width:240px" placeholder='[{"years":1,"price":100}]'></textarea>
      <input id="sfxCap" type="number" placeholder="per-user cap" style="width:110px">
      <button onclick="savePricing()">Save pricing</button>
      <button onclick="toggleSuffix(true)">Enable</button><button onclick="toggleSuffix(false)">Disable</button>
    </div>
    <h3>Reserved labels</h3>
    <div class="stats">
      <input id="rsvLabel" placeholder="label" style="width:140px">
      <input id="rsvEtld" placeholder="etld (empty = global)" style="width:180px">
      <input id="rsvReason" placeholder="reason" style="flex:1">
      <button onclick="addReserved()">Add</button><button onclick="removeReserved()">Remove</button>
    </div>
    <p id="rsvList" class="muted"></p>
  </div>
</section>

<section id="tab-settings" style="display:none">
  <div class="card"><h2>Settings (wizard content re-edit)</h2>
    <p class="muted">Secrets live in wrangler secrets; brand/contact/links are stored here.</p>
    <div class="stats">
      <input id="setName" placeholder="brandName" style="width:160px">
      <input id="setCopyright" placeholder="brandCopyright" style="width:200px">
      <input id="setContact" placeholder="contactEmail" style="width:200px">
      <input id="setAbuse" placeholder="abuseEmail" style="width:200px">
      <button onclick="saveSettings()">Save brand/contact step</button>
    </div>
    <div class="stats">
      <input id="setForum" placeholder="forumUrl (https)" style="width:240px">
      <input id="setTelegram" placeholder="telegramUrl (https)" style="width:240px">
      <button onclick="saveSettings('telegram')">Save links step</button>
    </div>
  </div>
</section>

<script>
${CLIENT_CORE}
function tab(name) {
  for (const s of document.querySelectorAll('section[id^=tab-]')) s.style.display = s.id === 'tab-' + name ? '' : 'none';
  for (const b of document.querySelectorAll('.tab')) b.style.background = b.dataset.tab === name ? 'var(--link)' : 'var(--primary)';
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => tab(b.dataset.tab)));

/* --------------------------------- users --------------------------------- */
async function loadUsers() {
  try {
    const q = new URLSearchParams();
    const query = document.getElementById('userQuery').value.trim(); if (query) q.set('query', query);
    const status = document.getElementById('userStatus').value; if (status) q.set('status', status);
    const users = await api('GET', '/api/admin/users' + (q.toString() ? '?' + q.toString() : '')).then((x) => x.users);
    const tb = document.getElementById('userTable'); clear(tb);
    tb.appendChild(tableHead(['email', 'name', 'role', 'status', 'created', '']));
    for (const u of users) {
      const ban = el('button', u.status === 'banned' ? 'unban' : 'ban');
      ban.style.background = u.status === 'banned' ? 'var(--ok)' : 'var(--danger)';
      ban.onclick = async () => {
        if (u.status === 'banned') { if (!confirm('unban ' + u.email + '?')) return; try { await api('POST', '/api/admin/users/' + u.id + '/unban', { confirm: true }); loadUsers(); } catch (e) { showErr(e); } return; }
        const reason = prompt('ban reason for ' + u.email + ':'); if (!reason) return;
        try { const r = await api('POST', '/api/admin/users/' + u.id + '/ban', { reason, note: 'admin console' }); alert('banned; ' + r.domainCount + ' domain(s) cascaded'); loadUsers(); } catch (e) { showErr(e); }
      };
      const adj = el('button', 'points'); adj.onclick = async () => {
        const delta = Number(prompt('points delta for ' + u.email + ' (±, non-zero):')); if (!delta) return;
        const reason = prompt('reason (goodwill/correction/penalty/promotion):', 'correction'); if (!reason) return;
        try { const r = await api('POST', '/api/admin/points/adjust', { userId: u.id, delta, reason, confirm: true }); alert('new balance: ' + r.balance); } catch (e) { showErr(e); }
      };
      tb.appendChild(row([u.email, u.displayName, u.role, u.status, fmtDate(u.createdAt)]));
      const act = tb.lastChild.lastChild; act.appendChild(ban); act.appendChild(document.createTextNode(' ')); act.appendChild(adj);
    }
  } catch (e) { showErr(e); }
}

/* -------------------------------- domains -------------------------------- */
async function loadDomains() {
  try {
    const q = new URLSearchParams();
    const query = document.getElementById('domQuery').value.trim(); if (query) q.set('query', query);
    const status = document.getElementById('domStatus').value; if (status) q.set('status', status);
    const domains = await api('GET', '/api/admin/domains' + (q.toString() ? '?' + q.toString() : '')).then((x) => x.domains);
    const tb = document.getElementById('domTable'); clear(tb);
    tb.appendChild(tableHead(['fqdn', 'owner', 'status', 'expires', '']));
    for (const d of domains) {
      tb.appendChild(row([d.fqdn, d.userId, d.status, fmtDate(d.expiresAt)]));
    }
  } catch (e) { showErr(e); }
}
async function adminRenew() {
  const fqdn = document.getElementById('opFqdn').value.trim(); if (!fqdn) return alert('fqdn required');
  try { const r = await api('POST', '/api/admin/domains/renew', { fqdn, months: Number(document.getElementById('opMonths').value) }); alert('renewed until ' + new Date(r.expiresAt).toISOString().slice(0, 10)); loadDomains(); } catch (e) { showErr(e); }
}
async function adminRelease() {
  const fqdn = document.getElementById('opFqdn').value.trim(); if (!fqdn) return alert('fqdn required');
  if (!confirm('Release ' + fqdn + ' at the registry?')) return;
  try { await api('POST', '/api/admin/domains/release', { fqdn }); loadDomains(); } catch (e) { showErr(e); }
}
async function adminSuspend(on) {
  const fqdn = document.getElementById('opFqdn').value.trim(); if (!fqdn) return alert('fqdn required');
  const reason = on ? (prompt('suspension reason:') ?? 'policy violation') : 'restored';
  try { await api('POST', '/api/admin/domains/suspend', { fqdn, suspended: on, reason }); loadDomains(); } catch (e) { showErr(e); }
}

/* --------------------------------- zones --------------------------------- */
async function loadZones() {
  try {
    const zones = await api('GET', '/api/admin/zones').then((x) => x.zones);
    const tb = document.getElementById('zoneTable'); clear(tb);
    tb.appendChild(tableHead(['fqdn', 'sync', 'suspended', 'dnssec', '']));
    for (const z of zones) {
      const rec = el('button', 'reconverge'); rec.onclick = async () => { try { const r = await api('POST', '/api/admin/zones/' + encodeURIComponent(z.fqdn) + '/reconverge'); alert('applied ' + r.applied); } catch (e) { showErr(e); } };
      tb.appendChild(row([z.fqdn, z.syncStatus, z.suspended ? 'yes' : 'no', z.dnssec ? 'yes' : 'no']));
      tb.lastChild.lastChild.appendChild(rec);
    }
  } catch (e) { showErr(e); }
}

/* --------------------------------- orders --------------------------------- */
async function loadOrders() {
  try {
    const q = new URLSearchParams();
    const kind = document.getElementById('ordKind').value; if (kind) q.set('kind', kind);
    const status = document.getElementById('ordStatus').value; if (status) q.set('status', status);
    const orders = await api('GET', '/api/admin/orders' + (q.toString() ? '?' + q.toString() : '')).then((x) => x.orders);
    const tb = document.getElementById('ordTable'); clear(tb);
    tb.appendChild(tableHead(['time', 'fqdn', 'kind', 'status', 'points', 'idempotency key']));
    for (const o of orders) tb.appendChild(row([fmtDate(o.createdAt), o.fqdn, o.kind, o.status, o.pointsDelta, o.idempotencyKey]));
  } catch (e) { showErr(e); }
}

/* -------------------------------- holders -------------------------------- */
async function loadHolders() {
  try {
    const uid = document.getElementById('hUserId').value.trim();
    const holders = await api('GET', '/api/admin/holders' + (uid ? '?userId=' + encodeURIComponent(uid) : '')).then((x) => x.holders);
    const tb = document.getElementById('holderTable'); clear(tb);
    tb.appendChild(tableHead(['owner', 'label', 'name', 'email', 'country', 'created']));
    for (const h of holders) tb.appendChild(row([h.userId, h.label, h.firstName + ' ' + h.lastName, h.email, h.country, fmtDate(h.createdAt)]));
  } catch (e) { showErr(e); }
}

/* -------------------------------- invites -------------------------------- */
async function genInvites() {
  try {
    const r = await api('POST', '/api/admin/invites', { count: Number(document.getElementById('invCount').value), maxUses: Number(document.getElementById('invMax').value) });
    alert('generated:\\n' + r.invites.map((i) => i.code).join('\\n'));
    loadInvites();
  } catch (e) { showErr(e); }
}
async function loadInvites() {
  try {
    const invites = await api('GET', '/api/admin/invites').then((x) => x.invites);
    const tb = document.getElementById('invTable'); clear(tb);
    tb.appendChild(tableHead(['code', 'uses left', 'max', 'status', 'expires', '']));
    for (const i of invites) {
      const btn = el('button', i.status === 'disabled' ? 'enable' : 'disable');
      btn.onclick = async () => { try { await api('POST', '/api/admin/invites/' + i.id + '/disabled', { disabled: i.status !== 'disabled' }); loadInvites(); } catch (e) { showErr(e); } };
      tb.appendChild(row([i.code, i.usesLeft, i.maxUses, i.status, fmtDate(i.expiresAt)]));
      tb.lastChild.lastChild.appendChild(btn);
    }
  } catch (e) { showErr(e); }
}

/* --------------------------------- abuse --------------------------------- */
async function loadAbuse() {
  try {
    const reports = await api('GET', '/api/admin/abuse').then((x) => x.reports);
    const tb = document.getElementById('abuseTable'); clear(tb);
    tb.appendChild(tableHead(['time', 'ticket', 'fqdn', 'categories', 'status', 'note']));
    for (const r of reports) {
      const noteBtn = el('button', 'note'); noteBtn.onclick = async () => { const note = prompt('handling note:'); if (note === null) return; try { await api('POST', '/api/admin/abuse/' + r.id + '/note', { note }); loadAbuse(); } catch (e) { showErr(e); } };
      tb.appendChild(row([fmtDate(r.createdAt), r.ticket ?? r.id, r.fqdn, (r.categories ?? []).join(','), r.status, r.handlingNote ?? '']));
      tb.lastChild.lastChild.appendChild(noteBtn);
    }
  } catch (e) { showErr(e); }
}

/* --------------------------------- audit --------------------------------- */
let auditCursor = null;
async function loadAudit(reset) {
  try {
    if (reset) { auditCursor = null; clear(document.getElementById('auditTable')); document.getElementById('auditTable').appendChild(tableHead(['time', 'actor', 'action', 'target', 'diff'])); }
    const q = auditCursor ? '?cursor=' + encodeURIComponent(auditCursor) : '';
    const r = await api('GET', '/api/admin/audit' + q);
    const tb = document.getElementById('auditTable');
    for (const i of r.items) tb.appendChild(row([fmtDate(i.createdAt), i.actorId ?? 'system', i.action, i.targetType + ':' + i.targetId, i.diff ?? '']));
    auditCursor = r.nextCursor;
  } catch (e) { showErr(e); }
}

/* -------------------------------- suffixes -------------------------------- */
async function loadSuffixes() {
  try {
    const suffixes = await api('GET', '/api/public/suffixes').then((x) => x.suffixes);
    const tb = document.getElementById('sfxTable'); clear(tb);
    tb.appendChild(tableHead(['etld', 'enabled', 'label length', '']));
    for (const s of suffixes) {
      const t1 = el('button', s.enabled ? 'disable' : 'enable');
      t1.onclick = async () => { try { await api('POST', '/api/admin/suffixes/' + encodeURIComponent(s.etld) + '/enabled', { enabled: !s.enabled }); loadSuffixes(); } catch (e) { showErr(e); } };
      tb.appendChild(row(['.' + s.etld, s.enabled ? 'open' : 'closed', s.minLabelLength + '–' + s.maxLabelLength]));
      tb.lastChild.lastChild.appendChild(t1);
    }
  } catch (e) { showErr(e); }
}
async function savePricing() {
  const etld = document.getElementById('sfxEtld').value.trim(); if (!etld) return alert('etld required');
  let tiers; try { tiers = JSON.parse(document.getElementById('sfxTiers').value || 'undefined'); } catch (e) { return alert('tiers must be JSON'); }
  const body = {};
  if (tiers !== undefined) body.priceTiers = tiers;
  const cap = document.getElementById('sfxCap').value.trim();
  if (cap !== '') body.perUserCap = Number(cap);
  try { await api('POST', '/api/admin/suffixes/' + encodeURIComponent(etld) + '/pricing', body); alert('saved'); } catch (e) { showErr(e); }
}
async function toggleSuffix(on) {
  const etld = document.getElementById('sfxEtld').value.trim(); if (!etld) return alert('etld required');
  try { await api('POST', '/api/admin/suffixes/' + encodeURIComponent(etld) + '/enabled', { enabled: on }); loadSuffixes(); } catch (e) { showErr(e); }
}
async function addReserved() {
  const label = document.getElementById('rsvLabel').value.trim(); if (!label) return alert('label required');
  const etld = document.getElementById('rsvEtld').value.trim() || null;
  const reason = document.getElementById('rsvReason').value.trim() || 'admin console';
  try { await api('POST', '/api/admin/reserved-labels', { label, etld, reason }); loadReserved(); } catch (e) { showErr(e); }
}
async function removeReserved() {
  const label = document.getElementById('rsvLabel').value.trim(); if (!label) return alert('label required');
  const etld = document.getElementById('rsvEtld').value.trim() || null;
  try { await api('POST', '/api/admin/reserved-labels/remove', { label, etld }); loadReserved(); } catch (e) { showErr(e); }
}
function loadReserved() {
  document.getElementById('rsvList').textContent = 'reserved labels are enforced at registration; list lives in the suffixes module';
}

/* -------------------------------- settings -------------------------------- */
async function saveSettings(step) {
  if (step === 'telegram') {
    const body = { step: 'telegram', forumUrl: document.getElementById('setForum').value.trim() || '', telegramUrl: document.getElementById('setTelegram').value.trim() || '' };
    try { await api('POST', '/api/setup/step', body); alert('saved'); } catch (e) { showErr(e); }
    return;
  }
  const body = { step: 'brand', brandName: document.getElementById('setName').value.trim() || undefined, brandCopyright: document.getElementById('setCopyright').value.trim() || undefined };
  try {
    await api('POST', '/api/setup/step', body);
    await api('POST', '/api/setup/step', { step: 'contact', contactEmail: document.getElementById('setContact').value.trim() || undefined });
    await api('POST', '/api/setup/step', { step: 'abuse', abuseEmail: document.getElementById('setAbuse').value.trim() || undefined });
    alert('saved');
  } catch (e) { showErr(e); }
}

tab('users'); loadUsers(); loadSuffixes(); loadReserved();
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav });
}
