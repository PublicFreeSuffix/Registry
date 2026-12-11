/**
 * src/views/kit.ts — shared browser runtime injected into SSR shells
 * (console / admin). One source of truth for the client component layer:
 *
 *   api()        envelope-aware fetch wrapper
 *   toast()      overlay feedback (aria-live polite host, auto-dismiss)
 *   dialog kit   native <dialog> promise helpers: uiAlert/uiConfirm/uiPrompt
 *                (replaces every alert/confirm/prompt in user flows)
 *   table kit    head()/row()/loadingRow()/emptyRow() — DOM-built only
 *   busy()       button pending state (disabled + aria-busy)
 *   copyText()   clipboard with execCommand fallback
 *
 * XSS-by-construction: all dynamic user data enters the DOM via
 * textContent/createElement — never HTML string interpolation.
 * (This file lives under src/views/ so the single-fetch-surface guard
 * exempts its client-side fetch of our own JSON API.)
 */

export const CLIENT_KIT = `
/* ------------------------------ api ------------------------------ */
async function api(method, path, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const res = await fetch(path, opt);
  let j; try { j = await res.json(); } catch (e) { throw { code: 'bad_response', message: 'HTTP ' + res.status }; }
  if (!j.ok) throw j.error;
  return j.data;
}

/* --------------------------- dom basics --------------------------- */
function el(tag, text, attrs) {
  const n = document.createElement(tag);
  if (text !== null && text !== undefined) n.textContent = String(text);
  if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
  return n;
}
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
function head(cols) { const tr = el('tr'); for (const c of cols) tr.appendChild(el('th', c)); return tr; }
function row(cells) { const tr = el('tr'); for (const c of cells) { const td = el('td'); if (c && c.nodeType) td.appendChild(c); else if (c !== undefined) td.textContent = c === null ? '—' : c; tr.appendChild(td); } return tr; }
function loadingRow(tb, cols) { const tr = el('tr'); const td = el('td', '…'); td.colSpan = cols.length; td.className = 'empty-row'; tr.appendChild(td); clear(tb); tb.appendChild(head(cols)); tb.appendChild(tr); }
function emptyRow(tb, cols, msg) { const tr = el('tr'); const td = el('td', msg || 'nothing here yet'); td.colSpan = cols.length; td.className = 'empty-row'; tr.appendChild(td); if (!tb.querySelector('th')) tb.appendChild(head(cols)); tb.appendChild(tr); }
function fmtDate(ms) { return ms ? new Date(ms).toISOString().slice(0, 10) : '—'; }
function fmtDateTime(ms) { return ms ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ') : '—'; }

/* --------------------------- busy state --------------------------- */
function busy(btn, on) {
  if (!btn) return;
  btn.disabled = !!on;
  if (on) btn.setAttribute('aria-busy', 'true'); else btn.removeAttribute('aria-busy');
}

/* ----------------------------- toast ----------------------------- */
function toast(msg, kind) {
  let root = document.getElementById('toaster');
  if (!root) {
    root = el('div'); root.id = 'toaster';
    root.setAttribute('role', 'status'); root.setAttribute('aria-live', 'polite');
    document.body.appendChild(root);
  }
  const t = el('div', msg); t.className = 'toast' + (kind === 'err' ? ' err' : '');
  root.appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .25s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 260); }, kind === 'err' ? 5400 : 3200);
}
function showErr(e) { toast((e && e.code ? e.code : 'error') + (e && e.message ? ' — ' + e.message : ''), 'err'); }

/* ------------------------ dialog components ------------------------
 * Native <dialog>: focus trap, Esc-to-cancel and backdrop for free.
 * All text set via textContent — safe for user-derived strings.       */
function dialog(opts) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    dlg.setAttribute('aria-modal', 'true');
    const body = el('div'); body.className = 'dlg-body';
    body.appendChild(el('h3', opts.title ?? '', { class: 'dlg-title' }));
    if (opts.message) body.appendChild(el('p', opts.message, { class: 'dlg-msg' }));
    let input = null;
    if (opts.input) {
      input = el('input');
      input.type = opts.input.type || 'text';
      input.value = opts.input.value || '';
      if (opts.input.placeholder) input.placeholder = opts.input.placeholder;
      input.className = 'dlg-input';
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('aria-label', opts.title || 'input');
      body.appendChild(input);
    }
    const actions = el('div'); actions.className = 'dlg-actions';
    let result = input ? null : false;
    const done = () => { try { dlg.close(); } catch (e) {} };
    const okBtn = el('button', opts.ok ?? 'OK');
    if (opts.danger) okBtn.className = 'danger';
    okBtn.onclick = () => { result = input ? input.value : true; done(); };
    actions.appendChild(okBtn);
    if (!opts.single) {
      const cancelBtn = el('button', opts.cancel ?? 'Cancel');
      cancelBtn.onclick = () => done();
      actions.insertBefore(cancelBtn, okBtn);
    }
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    dlg.addEventListener('cancel', () => { result = input ? null : false; });
    dlg.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); okBtn.onclick(); } });
    body.appendChild(actions);
    dlg.appendChild(body);
    document.body.appendChild(dlg);
    dlg.showModal();
    if (input) setTimeout(() => { input.focus(); if (opts.input.select) input.select(); }, 30);
    else setTimeout(() => okBtn.focus(), 30);
  });
}
function uiAlert(title, message, okLabel) { return dialog({ title, message, single: true, ok: okLabel || 'OK' }); }
function uiConfirm(title, message, opts) {
  return dialog({ title, message: message || '', ok: (opts && opts.okLabel) || 'OK', cancel: (opts && opts.cancelLabel) || 'Cancel', danger: opts && opts.danger });
}
function uiPrompt(title, opts) {
  return dialog({ title, message: opts && opts.message, ok: (opts && opts.okLabel) || 'OK', cancel: 'Cancel',
    input: { type: (opts && opts.type) || 'text', value: opts && opts.value, placeholder: opts && opts.placeholder } });
}

/* ----------------------------- copy ----------------------------- */
function copyText(text) {
  const done = () => toast('Copied ✓');
  const fallback = () => {
    const ta = el('textarea', text);
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) {}
    ta.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
}
function refresh() { location.reload(); }
`;
