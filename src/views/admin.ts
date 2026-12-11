/**
 * src/views/admin.ts — the admin console (SSR shell + DOM-built client app).
 * Sections mirror docs/PLAN.md §2.3: users / domains / zones / orders /
 * holders / invites / abuse / audit / suffixes (pricing + reserved labels) /
 * settings. Composed from the ui.ts component kit + kit.ts client runtime
 * (dialogs instead of confirm/prompt, toasts instead of alert). Same
 * XSS-by-construction discipline as views/console.ts.
 */

import { esc, layout, type Locale, card, field, btn, banner, statCard, tableWrap, segmentedTabs } from "../ui";
import { CLIENT_KIT } from "./kit";

export interface AdminSeed {
  brand: string;
  locale: Locale;
  user: { email: string; role: string };
  suffixes: { etld: string; enabled: boolean }[];
}

export function renderAdminPage(d: AdminSeed): string {
  const sections = ["users", "domains", "zones", "orders", "holders", "invites", "abuse", "audit", "suffixes", "settings"];
  const nav = `<a href="/">${esc(d.brand)}</a><a href="/dashboard">Dashboard</a><a href="/pricing">Pricing</a><form method="post" action="/api/auth/signout"><button class="sm">Sign out</button></form>`;
  const body = `
<div class="stats">
  ${statCard(d.user.email, d.user.role + " · admin console", { cls: "mail" })}
</div>
${segmentedTabs("tabs", sections.map((s) => ({ key: s, label: s })))}

<section id="tab-users">
  ${card(
    `<div class="form-row">
      ${field("Search", `<input id="userQuery" placeholder="email / name">`)}
      ${field("Status", `<select id="userStatus"><option value="">any</option><option>active</option><option>banned</option><option>deleted</option></select>`, { slim: true })}
      ${btn("Search", { kind: "primary", onclick: "loadUsers(this)" })}
    </div>
    ${tableWrap("userTable")}`,
    { title: "Users", sub: "Ban cascades to all domains owned by the user (suspension at the registry). Points adjustments are audit-logged." },
  )}
</section>

<section id="tab-domains" hidden>
  ${card(
    `<div class="form-row">
      ${field("Search", `<input id="domQuery" placeholder="fqdn" class="mono" spellcheck="false">`)}
      ${field("Status", `<select id="domStatus"><option value="">any</option><option>active</option><option>banned</option><option>expired</option><option>suspended</option><option>released</option></select>`, { slim: true })}
      ${btn("Search", { kind: "primary", onclick: "loadDomains(this)" })}
    </div>
    ${tableWrap("domTable")}`,
    { title: "Domains" },
  )}
  ${card(
    `<div class="form-row">
      ${field("fqdn", `<input id="opFqdn" class="mono" placeholder="myname.etld" spellcheck="false">`)}
      ${field("Months", `<input id="opMonths" type="number" value="12" min="1" max="36">`, { slim: true })}
      ${btn("Renew", { onclick: "adminRenew(this)" })}
      ${btn("Release", { kind: "danger", onclick: "adminRelease(this)" })}
      ${btn("Suspend", { onclick: "adminSuspend(true, this)" })}
      ${btn("Resume", { kind: "ghost", onclick: "adminSuspend(false, this)" })}
    </div>
    ${banner("opResult", "info")}`,
    { title: "Manual operations", sub: "Direct registry-level operations. Release and suspend are irreversible or disruptive — confirm dialogs are shown.", danger: true },
  )}
</section>

<section id="tab-zones" hidden>
  ${card(
    `${tableWrap("zoneTable")}
    <div class="form-actions">${btn("Refresh", { onclick: "loadZones(this)" })}</div>`,
    { title: "DNS zones", sub: "Reconverge re-applies the portal-authoritative record set to the registry zone." },
  )}
</section>

<section id="tab-orders" hidden>
  ${card(
    `<div class="form-row">
      ${field("Kind", `<select id="ordKind"><option value="">any</option><option>register</option><option>renew</option><option>release</option></select>`, { slim: true })}
      ${field("Status", `<select id="ordStatus"><option value="">any</option><option>created</option><option>points_locked</option><option>completed</option><option>failed</option><option>refunded</option></select>`, { slim: true })}
      ${btn("Filter", { kind: "primary", onclick: "loadOrders(this)" })}
    </div>
    ${tableWrap("ordTable")}`,
    { title: "Orders", sub: "Idempotency keys guarantee one charge per intent — retries never double-bill." },
  )}
</section>

<section id="tab-holders" hidden>
  ${card(
    `<div class="form-row">
      ${field("userId filter", `<input id="hUserId" placeholder="optional">`)}
      ${btn("Load", { kind: "primary", onclick: "loadHolders(this)" })}
    </div>
    ${tableWrap("holderTable")}`,
    { title: "Holders (global)" },
  )}
</section>

<section id="tab-invites" hidden>
  ${card(
    `<div class="form-row">
      ${field("Count", `<input id="invCount" type="number" value="5" min="1" max="50">`, { slim: true })}
      ${field("Max uses", `<input id="invMax" type="number" value="1" min="1">`, { slim: true })}
      ${btn("Generate", { kind: "primary", onclick: "genInvites(this)" })}
    </div>
    ${tableWrap("invTable")}`,
    { title: "Invites", sub: "New accounts require a valid invite code at first sign-up." },
  )}
</section>

<section id="tab-abuse" hidden>
  ${card(
    `${tableWrap("abuseTable")}
    <div class="form-actions">${btn("Refresh", { onclick: "loadAbuse(this)" })}</div>`,
    { title: "Abuse reports", sub: "Reporter IPs are stored hashed. Notes are appended to the ticket." },
  )}
</section>

<section id="tab-audit" hidden>
  ${card(
    `${tableWrap("auditTable")}
    <div class="form-actions">${btn("Load latest", { onclick: "loadAudit(true, this)" })} ${btn("Load more", { kind: "ghost", onclick: "loadAudit(false, this)" })}</div>`,
    { title: "Audit log", sub: "Append-only. Every admin mutation and points movement lands here." },
  )}
</section>

<section id="tab-suffixes" hidden>
  ${card(
    `${tableWrap("sfxTable")}
    <h3>Pricing / caps for <span class="chip" id="sfxSel">—</span></h3>
    <div class="form-row">
      ${field("etld", `<input id="sfxEtld" class="mono" placeholder="etld" spellcheck="false">`)}
      ${field("Price tiers (JSON)", `<textarea id="sfxTiers" rows="2" placeholder='[{"years":1,"price":100}]'></textarea>`)}
      ${field("Per-user cap", `<input id="sfxCap" type="number" placeholder="unlimited" min="0">`, { slim: true })}
      ${btn("Save pricing", { kind: "primary", onclick: "savePricing(this)" })}
      ${btn("Enable", { onclick: "toggleSuffix(true, this)" })}
      ${btn("Disable", { kind: "danger", onclick: "toggleSuffix(false, this)" })}
    </div>
    ${banner("sfxResult", "info")}
    <h3>Reserved labels</h3>
    <div class="form-row">
      ${field("Label", `<input id="rsvLabel" class="mono" placeholder="label" spellcheck="false">`)}
      ${field("etld", `<input id="rsvEtld" class="mono" placeholder="empty = global" spellcheck="false">`)}
      ${field("Reason", `<input id="rsvReason" placeholder="reason">`)}
      ${btn("Add", { kind: "primary", onclick: "addReserved(this)" })}
      ${btn("Remove", { kind: "danger", onclick: "removeReserved(this)" })}
    </div>
    <p class="muted">Reserved labels are enforced at registration time.</p>`,
    { title: "Suffixes", sub: "The portal is price-authoritative: tier prices here override registry pricing." },
  )}
</section>

<section id="tab-settings" hidden>
  ${card(
    `<div class="form-grid">
      ${field("brandName", `<input id="setName" placeholder="brandName">`)}
      ${field("brandCopyright", `<input id="setCopyright" placeholder="brandCopyright">`)}
      ${field("contactEmail", `<input id="setContact" type="email" autocomplete="email" placeholder="contactEmail">`)}
      ${field("abuseEmail", `<input id="setAbuse" type="email" autocomplete="email" placeholder="abuseEmail">`)}
    </div>
    <div class="form-actions">${btn("Save brand/contact step", { kind: "primary", onclick: "saveSettings(null, this)" })}</div>
    <h3>Links</h3>
    <div class="form-grid">
      ${field("forumUrl", `<input id="setForum" type="url" placeholder="https://forum.example.com">`)}
      ${field("telegramUrl", `<input id="setTelegram" type="url" placeholder="https://t.me/example">`)}
    </div>
    <div class="form-actions">${btn("Save links step", { kind: "primary", onclick: "saveSettings('telegram', this)" })}</div>
    ${banner("setResult", "info")}`,
    { title: "Settings", sub: "Wizard content re-edit. Secrets live in environment secrets — never here." },
  )}
</section>

<script>
${CLIENT_KIT}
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
function setBanner(id, kind, msg) { const b = document.getElementById(id); b.className = 'banner ' + kind + ' show'; b.textContent = msg; }

/* --------------------------------- users --------------------------------- */
async function loadUsers(btnEl) {
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('userTable');
  const cols = ['email', 'name', 'role', 'status', 'created', ''];
  loadingRow(tb, cols);
  try {
    const q = new URLSearchParams();
    const query = document.getElementById('userQuery').value.trim(); if (query) q.set('query', query);
    const status = document.getElementById('userStatus').value; if (status) q.set('status', status);
    const users = await api('GET', '/api/admin/users' + (q.toString() ? '?' + q.toString() : '')).then((x) => x.users);
    clear(tb); tb.appendChild(head(cols));
    if (!users.length) { emptyRow(tb, cols, 'no users match'); return; }
    for (const u of users) {
      const ban = el('button', u.status === 'banned' ? 'unban' : 'ban', { class: 'sm' + (u.status === 'banned' ? '' : ' danger') });
      ban.onclick = async (ev) => {
        if (u.status === 'banned') {
          const ok = await uiConfirm('Unban ' + u.email + '?', 'Domains suspended by the ban cascade stay suspended until individually resumed.', { okLabel: 'Unban' });
          if (!ok) return;
          busy(ev.target, true);
          try { await api('POST', '/api/admin/users/' + u.id + '/unban', { confirm: true }); loadUsers(); } catch (e) { showErr(e); busy(ev.target, false); }
          return;
        }
        const reason = await uiPrompt('Ban ' + u.email + '?', { message: 'All domains owned by this user will be suspended at the registry.', placeholder: 'ban reason', okLabel: 'Ban user' });
        if (!reason) return;
        busy(ev.target, true);
        try { const r = await api('POST', '/api/admin/users/' + u.id + '/ban', { reason: reason, note: 'admin console' }); toast('banned · ' + r.domainCount + ' domain(s) cascaded'); loadUsers(); } catch (e) { showErr(e); busy(ev.target, false); }
      };
      const adj = el('button', 'points', { class: 'sm ghost' });
      adj.onclick = async (ev) => {
        const delta = await uiPrompt('Points adjustment — ' + u.email, { message: 'Delta can be negative.', placeholder: '+100 / -50', type: 'number' });
        if (delta === null || !Number(delta)) return;
        const reason = await uiPrompt('Reason (audit-logged)', { placeholder: 'goodwill / correction / penalty / promotion', value: 'correction' });
        if (!reason) return;
        busy(ev.target, true);
        try { const r = await api('POST', '/api/admin/points/adjust', { userId: u.id, delta: Number(delta), reason: reason, confirm: true }); await uiAlert('Adjusted', 'new balance: ' + r.balance); loadUsers(); } catch (e) { showErr(e); }
        finally { busy(ev.target, false); }
      };
      const tr = row([u.email, u.displayName, u.role, '', '']);
      const stTd = tr.children[3];
      const st = el('span', u.status);
      if (u.status === 'active') st.className = 'badge-ok';
      else if (u.status === 'banned') st.className = 'badge-bad';
      else st.className = 'muted';
      stTd.appendChild(st);
      tr.children[4].textContent = fmtDate(u.createdAt);
      const act = el('td'); act.className = 'actions'; act.appendChild(ban); act.appendChild(adj);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}

/* -------------------------------- domains -------------------------------- */
async function loadDomains(btnEl) {
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('domTable');
  const cols = ['fqdn', 'owner', 'status', 'expires'];
  loadingRow(tb, cols);
  try {
    const q = new URLSearchParams();
    const query = document.getElementById('domQuery').value.trim(); if (query) q.set('query', query);
    const status = document.getElementById('domStatus').value; if (status) q.set('status', status);
    const domains = await api('GET', '/api/admin/domains' + (q.toString() ? '?' + q.toString() : '')).then((x) => x.domains);
    clear(tb); tb.appendChild(head(cols));
    if (!domains.length) { emptyRow(tb, cols, 'no domains match'); return; }
    for (const d of domains) {
      const tr = row([d.fqdn, d.userId, '', fmtDate(d.expiresAt)]);
      const st = el('span', d.status);
      if (d.status === 'active') st.className = 'badge-ok';
      else if (d.status === 'banned' || d.status === 'suspended' || d.status === 'expired') st.className = 'badge-bad';
      else st.className = 'muted';
      tr.children[2].appendChild(st);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}
function opFqdn() {
  const fqdn = document.getElementById('opFqdn').value.trim();
  if (!fqdn) { toast('fqdn required', 'err'); return null; }
  return fqdn;
}
async function adminRenew(btnEl) {
  const fqdn = opFqdn(); if (!fqdn) return;
  const months = Number(document.getElementById('opMonths').value);
  if (!months || months < 1 || months > 36) { toast('months must be 1–36', 'err'); return; }
  busy(btnEl, true);
  try { const r = await api('POST', '/api/admin/domains/renew', { fqdn: fqdn, months: months }); setBanner('opResult', 'ok', 'renewed until ' + new Date(r.expiresAt).toISOString().slice(0, 10)); loadDomains(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function adminRelease(btnEl) {
  const fqdn = opFqdn(); if (!fqdn) return;
  const ok = await uiConfirm('Release ' + fqdn + '?', 'Soft-deleted at the registry; 365-day cooldown for everyone. Irreversible.', { danger: true, okLabel: 'Release' });
  if (!ok) return;
  busy(btnEl, true);
  try { await api('POST', '/api/admin/domains/release', { fqdn: fqdn }); setBanner('opResult', 'ok', fqdn + ' released'); loadDomains(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function adminSuspend(on, btnEl) {
  const fqdn = opFqdn(); if (!fqdn) return;
  let reason = 'restored';
  if (on) {
    reason = await uiPrompt('Suspend ' + fqdn + '?', { message: 'Delegation stops at the registry.', placeholder: 'suspension reason', value: 'policy violation' });
    if (!reason) return;
  }
  busy(btnEl, true);
  try { await api('POST', '/api/admin/domains/suspend', { fqdn: fqdn, suspended: on, reason: reason }); setBanner('opResult', 'ok', fqdn + (on ? ' suspended' : ' resumed')); loadDomains(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}

/* --------------------------------- zones --------------------------------- */
async function loadZones(btnEl) {
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('zoneTable');
  const cols = ['fqdn', 'sync', 'suspended', 'dnssec', ''];
  loadingRow(tb, cols);
  try {
    const zones = await api('GET', '/api/admin/zones').then((x) => x.zones);
    clear(tb); tb.appendChild(head(cols));
    if (!zones.length) { emptyRow(tb, cols, 'no zones provisioned yet'); return; }
    for (const z of zones) {
      const rec = el('button', 'reconverge', { class: 'sm' });
      rec.onclick = async (ev) => { busy(ev.target, true); try { const r = await api('POST', '/api/admin/zones/' + encodeURIComponent(z.fqdn) + '/reconverge'); toast('applied ' + r.applied); } catch (e) { showErr(e); } finally { busy(ev.target, false); } };
      const tr = row([z.fqdn, z.syncStatus, z.suspended ? 'yes' : 'no', z.dnssec ? 'yes' : 'no']);
      const act = el('td'); act.className = 'actions'; act.appendChild(rec);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}

/* --------------------------------- orders --------------------------------- */
async function loadOrders(btnEl) {
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('ordTable');
  const cols = ['time', 'fqdn', 'kind', 'status', 'points', 'idempotency key'];
  loadingRow(tb, cols);
  try {
    const q = new URLSearchParams();
    const kind = document.getElementById('ordKind').value; if (kind) q.set('kind', kind);
    const status = document.getElementById('ordStatus').value; if (status) q.set('status', status);
    const orders = await api('GET', '/api/admin/orders' + (q.toString() ? '?' + q.toString() : '')).then((x) => x.orders);
    clear(tb); tb.appendChild(head(cols));
    if (!orders.length) { emptyRow(tb, cols, 'no orders match'); return; }
    for (const o of orders) tb.appendChild(row([fmtDateTime(o.createdAt), o.fqdn, o.kind, o.status, o.pointsDelta, o.idempotencyKey]));
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}

/* -------------------------------- holders -------------------------------- */
async function loadHolders(btnEl) {
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('holderTable');
  const cols = ['owner', 'label', 'name', 'email', 'country', 'created'];
  loadingRow(tb, cols);
  try {
    const uid = document.getElementById('hUserId').value.trim();
    const holders = await api('GET', '/api/admin/holders' + (uid ? '?userId=' + encodeURIComponent(uid) : '')).then((x) => x.holders);
    clear(tb); tb.appendChild(head(cols));
    if (!holders.length) { emptyRow(tb, cols, 'no holders found'); return; }
    for (const h of holders) tb.appendChild(row([h.userId, h.label, h.firstName + ' ' + h.lastName, h.email, h.country, fmtDate(h.createdAt)]));
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}

/* -------------------------------- invites -------------------------------- */
async function genInvites(btnEl) {
  busy(btnEl, true);
  try {
    const r = await api('POST', '/api/admin/invites', { count: Number(document.getElementById('invCount').value), maxUses: Number(document.getElementById('invMax').value) });
    await uiAlert('Invites generated', r.invites.map((i) => i.code).join('\\n'));
    loadInvites();
  } catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function loadInvites() {
  const tb = document.getElementById('invTable');
  const cols = ['code', 'uses left', 'max', 'status', 'expires', ''];
  try {
    const invites = await api('GET', '/api/admin/invites').then((x) => x.invites);
    if (!invites.length) { emptyRow(tb, cols, 'no invites yet'); return; }
    clear(tb); tb.appendChild(head(cols));
    for (const i of invites) {
      const btnEl = el('button', i.status === 'disabled' ? 'enable' : 'disable', { class: 'sm' });
      btnEl.onclick = async (ev) => { busy(ev.target, true); try { await api('POST', '/api/admin/invites/' + i.id + '/disabled', { disabled: i.status !== 'disabled' }); loadInvites(); } catch (e) { showErr(e); busy(ev.target, false); } };
      const tr = row([i.code, i.usesLeft, i.maxUses, i.status, fmtDate(i.expiresAt)]);
      const act = el('td'); act.className = 'actions'; act.appendChild(btnEl);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
}

/* --------------------------------- abuse --------------------------------- */
async function loadAbuse(btnEl) {
  if (btnEl) busy(btnEl, true);
  const tb = document.getElementById('abuseTable');
  const cols = ['time', 'ticket', 'fqdn', 'categories', 'status', 'note', ''];
  loadingRow(tb, cols);
  try {
    const reports = await api('GET', '/api/admin/abuse').then((x) => x.reports);
    clear(tb); tb.appendChild(head(cols));
    if (!reports.length) { emptyRow(tb, cols, 'no reports — quiet is good'); return; }
    for (const r of reports) {
      const noteBtn = el('button', 'note', { class: 'sm' });
      noteBtn.onclick = async (ev) => {
        const note = await uiPrompt('Handling note — ' + (r.ticket ?? r.id), { value: r.handlingNote ?? '' });
        if (note === null) return;
        busy(ev.target, true);
        try { await api('POST', '/api/admin/abuse/' + r.id + '/note', { note: note }); loadAbuse(); } catch (e) { showErr(e); busy(ev.target, false); }
      };
      const tr = row([fmtDateTime(r.createdAt), r.ticket ?? r.id, r.fqdn, (r.categories ?? []).join(','), r.status, r.handlingNote ?? '']);
      const act = el('td'); act.className = 'actions'; act.appendChild(noteBtn);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
  finally { if (btnEl) busy(btnEl, false); }
}

/* --------------------------------- audit --------------------------------- */
let auditCursor = null;
async function loadAudit(reset, btnEl) {
  if (btnEl) busy(btnEl, true);
  try {
    if (reset) { auditCursor = null; clear(document.getElementById('auditTable')); document.getElementById('auditTable').appendChild(head(['time', 'actor', 'action', 'target', 'diff'])); }
    const q = auditCursor ? '?cursor=' + encodeURIComponent(auditCursor) : '';
    const r = await api('GET', '/api/admin/audit' + q);
    const tb = document.getElementById('auditTable');
    if (reset && !r.items.length) { emptyRow(tb, ['time', 'actor', 'action', 'target', 'diff'], 'no audit entries yet'); }
    for (const i of r.items) tb.appendChild(row([fmtDateTime(i.createdAt), i.actorId ?? 'system', i.action, i.targetType + ':' + i.targetId, i.diff ?? '']));
    auditCursor = r.nextCursor;
  } catch (e) { showErr(e); }
  finally { if (btnEl) busy(btnEl, false); }
}

/* -------------------------------- suffixes -------------------------------- */
async function loadSuffixes() {
  const tb = document.getElementById('sfxTable');
  const cols = ['etld', 'enabled', 'label length', ''];
  try {
    const suffixes = await api('GET', '/api/public/suffixes').then((x) => x.suffixes);
    if (!suffixes.length) { emptyRow(tb, cols, 'no suffixes — run setup or sync the catalog'); return; }
    clear(tb); tb.appendChild(head(cols));
    for (const s of suffixes) {
      const t1 = el('button', s.enabled ? 'disable' : 'enable', { class: 'sm' + (s.enabled ? ' danger' : '') });
      t1.onclick = async (ev) => { busy(ev.target, true); try { await api('POST', '/api/admin/suffixes/' + encodeURIComponent(s.etld) + '/enabled', { enabled: !s.enabled }); loadSuffixes(); } catch (e) { showErr(e); busy(ev.target, false); } };
      const tr = row(['.' + s.etld, '', s.minLabelLength + '–' + s.maxLabelLength]);
      const st = el('span', s.enabled ? 'open' : 'closed');
      st.className = s.enabled ? 'badge-ok' : 'badge-bad';
      tr.children[1].appendChild(st);
      const act = el('td'); act.className = 'actions'; act.appendChild(t1);
      tr.appendChild(act);
      tb.appendChild(tr);
    }
  } catch (e) { showErr(e); clear(tb); }
}
async function savePricing(btnEl) {
  const etld = document.getElementById('sfxEtld').value.trim();
  if (!etld) { toast('etld required', 'err'); return; }
  let tiers;
  const raw = document.getElementById('sfxTiers').value.trim();
  if (raw) {
    try { tiers = JSON.parse(raw); } catch (e) { setBanner('sfxResult', 'err', 'price tiers must be valid JSON, e.g. [{"years":1,"price":100}]'); return; }
    if (!Array.isArray(tiers)) { setBanner('sfxResult', 'err', 'tiers must be an array of {years, price}'); return; }
  }
  const body = {};
  if (tiers !== undefined) body.priceTiers = tiers;
  const cap = document.getElementById('sfxCap').value.trim();
  if (cap !== '') body.perUserCap = Number(cap);
  busy(btnEl, true);
  try { await api('POST', '/api/admin/suffixes/' + encodeURIComponent(etld) + '/pricing', body); setBanner('sfxResult', 'ok', 'pricing saved for .' + etld); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function toggleSuffix(on, btnEl) {
  const etld = document.getElementById('sfxEtld').value.trim();
  if (!etld) { toast('etld required', 'err'); return; }
  busy(btnEl, true);
  try { await api('POST', '/api/admin/suffixes/' + encodeURIComponent(etld) + '/enabled', { enabled: on }); toast((on ? 'enabled ' : 'disabled ') + '.' + etld); loadSuffixes(); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function addReserved(btnEl) {
  const label = document.getElementById('rsvLabel').value.trim();
  if (!label) { toast('label required', 'err'); return; }
  const etld = document.getElementById('rsvEtld').value.trim() || null;
  const reason = document.getElementById('rsvReason').value.trim() || 'admin console';
  busy(btnEl, true);
  try { await api('POST', '/api/admin/reserved-labels', { label: label, etld: etld, reason: reason }); toast('reserved ' + label); setBanner('sfxResult', 'ok', 'reserved label added'); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}
async function removeReserved(btnEl) {
  const label = document.getElementById('rsvLabel').value.trim();
  if (!label) { toast('label required', 'err'); return; }
  const etld = document.getElementById('rsvEtld').value.trim() || null;
  busy(btnEl, true);
  try { await api('POST', '/api/admin/reserved-labels/remove', { label: label, etld: etld }); toast('reservation removed'); }
  catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}

/* -------------------------------- settings -------------------------------- */
async function saveSettings(step, btnEl) {
  busy(btnEl, true);
  try {
    if (step === 'telegram') {
      const body = { step: 'telegram', forumUrl: document.getElementById('setForum').value.trim() || '', telegramUrl: document.getElementById('setTelegram').value.trim() || '' };
      await api('POST', '/api/setup/step', body);
    } else {
      await api('POST', '/api/setup/step', { step: 'brand', brandName: document.getElementById('setName').value.trim() || undefined, brandCopyright: document.getElementById('setCopyright').value.trim() || undefined });
      await api('POST', '/api/setup/step', { step: 'contact', contactEmail: document.getElementById('setContact').value.trim() || undefined });
      await api('POST', '/api/setup/step', { step: 'abuse', abuseEmail: document.getElementById('setAbuse').value.trim() || undefined });
    }
    setBanner('setResult', 'ok', 'saved ✓');
  } catch (e) { showErr(e); }
  finally { busy(btnEl, false); }
}

/* prefix the sfxSel chip when the etld field changes */
document.getElementById('sfxEtld').addEventListener('input', (ev) => { document.getElementById('sfxSel').textContent = ev.target.value ? '.' + ev.target.value : '—'; });

tab('users'); loadUsers(); loadSuffixes();
</script>`;
  return layout({ brand: d.brand, locale: d.locale, body, nav, title: "Admin console" });
}
