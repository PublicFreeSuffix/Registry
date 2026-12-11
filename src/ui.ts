/**
 * src/ui.ts — server-side rendering kit + the design system.
 *
 * Architecture (ui-craft discipline):
 *   1. TOKENS — 3-layer design tokens: primitive → semantic → component.
 *      No bare hex outside the primitive layer; spacing on a 4/8 grid;
 *      radius from a fixed scale; light and dark are both intentionally designed.
 *   2. COMPONENTS — reusable SSR component helpers (card/field/btn/badge/
 *      banner/statCard/tableWrap). Views compose these; they never hand-roll
 *      markup for the same patterns.
 *   3. dict()/esc()/layout() — en/zh i18n, auto-escaping, whitelabel.
 *
 * Anti-slop contract: no `transition: all`, no bounce curves, no pure-black
 * text, no outline:none without a focus-visible alternative, no emoji icons,
 * no heading-level jumps, dialogs are native <dialog> (client kit).
 */

export function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export type Locale = "en" | "zh";

const DICTS = {
  en: {
    tagline: "The whitelabel registry portal",
    search: "Find your domain",
    check: "Check",
    available: "available",
    taken: "taken",
    reserved: "reserved",
    dashboard: "Dashboard",
    myDomains: "My domains",
    points: "Points",
    holders: "Holders",
    dns: "DNS",
    transfers: "Transfers",
    invites: "Invites",
    signIn: "Sign in",
    signOut: "Sign out",
    register: "Register",
    renew: "Renew",
    release: "Release",
    admin: "Admin",
    abuseReport: "Report abuse",
    status: "Status",
    expires: "Expires",
    balance: "balance",
    setupRequired: "First-run setup in progress — please come back shortly.",
    userBanned: "This account has been banned.",
    /* console additions */
    account: "Account",
    suffixLabel: "Suffix",
    yearsLabel: "Years",
    holderLabel: "Holder",
    nameField: "Name",
    transferOut: "Transfer out",
    transferIn: "Transfer in",
    pointsHistory: "Points history",
    sessions: "Sessions",
    linkedSignIn: "Linked sign-in methods",
    dangerZone: "Danger zone",
    save: "Save",
    cancel: "Cancel",
    add: "Add",
    copy: "Copy",
    newHolder: "New holder",
    editHolder: "Edit holder",
    addRecord: "Add record",
    batchImport: "BIND-lite batch import",
    exportZone: "export zone file",
    searchPlaceholder: "example",
    recentRegistrations: "Recent registrations",
    loading: "Loading…",
    empty: "Nothing here yet",
    inviteCode: "Invite code",
  },
  zh: {
    tagline: "白标注册局门户",
    search: "查询你的域名",
    check: "查询",
    available: "可注册",
    taken: "已注册",
    reserved: "保留",
    dashboard: "控制台",
    myDomains: "我的域名",
    points: "积分",
    holders: "持有人",
    dns: "解析",
    transfers: "过户",
    invites: "邀请",
    signIn: "登录",
    signOut: "退出",
    register: "注册",
    renew: "续费",
    release: "释放",
    admin: "管理",
    abuseReport: "滥用举报",
    status: "状态",
    expires: "到期",
    balance: "余额",
    setupRequired: "首次部署初始化进行中——请稍后再来。",
    userBanned: "该账户已被封禁。",
    /* console additions */
    account: "账户",
    suffixLabel: "后缀",
    yearsLabel: "年限",
    holderLabel: "持有人",
    nameField: "名称",
    transferOut: "转出",
    transferIn: "转入",
    pointsHistory: "积分记录",
    sessions: "会话",
    linkedSignIn: "登录方式绑定",
    dangerZone: "危险区",
    save: "保存",
    cancel: "取消",
    add: "添加",
    copy: "复制",
    newHolder: "新建持有人",
    editHolder: "编辑持有人",
    addRecord: "添加解析记录",
    batchImport: "BIND-lite 批量导入",
    exportZone: "导出区域文件",
    searchPlaceholder: "example",
    recentRegistrations: "Recent registrations",
    loading: "加载中…",
    empty: "暂无数据",
    inviteCode: "邀请码",
  },
} as const;

export type Dict = (typeof DICTS)["en"];

export function dict(locale: Locale): Dict {
  return DICTS[locale] as Dict;
}

export function detectLocale(header: string | undefined): Locale {
  if (header && /(^|,)\s*zh\b/i.test(header)) return "zh";
  return "en";
}

/* ======================================================================
 * LAYER 1 — design tokens (primitive → semantic)
 * ==================================================================== */

export const TOKENS = `
:root {
  color-scheme: light dark;

  /* ---- primitives: spacing (4/8 grid) ---- */
  --sp-1: 4px;  --sp-2: 8px;  --sp-3: 12px; --sp-4: 16px;
  --sp-5: 20px; --sp-6: 24px; --sp-8: 32px; --sp-10: 40px; --sp-12: 48px;

  /* ---- primitives: radius scale ---- */
  --r-xs: 8px; --r-sm: 10px; --r-md: 12px; --r-lg: 16px; --r-full: 999px;

  /* ---- primitives: type scale ---- */
  --text-xs: 11px; --text-sm: 12px; --text-13: 13px; --text-body: 15px;
  --text-lg: 17px; --text-title: 19px; --text-h1: 28px; --text-hero: 34px;

  /* ---- primitives: color (light scheme raw values) ---- */
  --c-bg: #f5f5f7;
  --c-surface: #ffffff;
  --c-surface-2: #f5f5f7;
  --c-text: #1d1d1f;
  --c-text-2: #6e6e73;
  --c-text-3: #aeaeb2;
  --c-sep: rgba(0,0,0,.09);
  --c-blue: #0071e3;
  --c-blue-press: #0060c4;
  --c-green: #1d8a46;
  --c-green-tint: rgba(52,199,89,.16);
  --c-orange: #ad5700;
  --c-orange-tint: rgba(255,149,0,.16);
  --c-red: #d70015;
  --c-red-tint: rgba(255,59,48,.12);
  --c-fill: #e8e8ed;
  --c-fill-hover: #dededf;
  --c-fill-fg: #1d1d1f;
  --c-seg: rgba(120,120,128,.14);
  --c-header: rgba(245,245,247,.78);
  --c-shadow-1: 0 1px 2px rgba(0,0,0,.04), 0 4px 14px rgba(0,0,0,.05);
  --c-shadow-2: 0 4px 12px rgba(0,0,0,.08), 0 18px 48px rgba(0,0,0,.16);
  --c-shadow-tab: 0 1px 4px rgba(0,0,0,.18);

  /* ---- semantic (purpose-named; dark mode re-points these) ---- */
  --color-bg: var(--c-bg);
  --color-surface: var(--c-surface);
  --color-field: var(--c-surface-2);
  --color-text: var(--c-text);
  --color-text-2: var(--c-text-2);
  --color-text-3: var(--c-text-3);
  --color-sep: var(--c-sep);
  --color-accent: var(--c-blue);
  --color-accent-press: var(--c-blue-press);
  --color-accent-tint: rgba(0,113,227,.12);
  --color-ok: var(--c-green);
  --color-ok-tint: var(--c-green-tint);
  --color-warn: var(--c-orange);
  --color-warn-tint: var(--c-orange-tint);
  --color-danger: var(--c-red);
  --color-danger-tint: var(--c-red-tint);
  --color-btn: var(--c-fill);
  --color-btn-hover: var(--c-fill-hover);
  --color-btn-fg: var(--c-fill-fg);
  --color-header-bg: var(--c-header);
  --seg: var(--c-seg);
  --shadow-1: var(--c-shadow-1);
  --shadow-2: var(--c-shadow-2);
  --shadow-tab: var(--c-shadow-tab);

  /* legacy aliases (kept until every view is migrated) */
  --paper: var(--color-bg);
  --border: var(--color-sep);
  --card: var(--color-surface);
  --fg: var(--color-text);
  --muted: var(--color-text-2);
  --primary: var(--c-fill-fg);
  --link: var(--color-accent);
  --ok: var(--color-ok);
  --danger: var(--color-danger);
  --radius: var(--r-lg);
  --radius-sm: var(--r-sm);
  --radius-xs: var(--r-xs);
  --mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
  --ease: cubic-bezier(.25,.1,.25,1);
}
@media (prefers-color-scheme: dark) {
  :root {
    --c-bg: #050506;
    --c-surface: #1c1c1e;
    --c-surface-2: #2c2c2e;
    --c-text: #f5f5f7;
    --c-text-2: #98989d;
    --c-text-3: #636366;
    --c-sep: rgba(255,255,255,.11);
    --c-blue: #0a84ff;
    --c-blue-press: #409cff;
    --c-green: #30d158;
    --c-green-tint: rgba(48,209,88,.18);
    --c-orange: #ff9f0a;
    --c-orange-tint: rgba(255,159,10,.18);
    --c-red: #ff453a;
    --c-red-tint: rgba(255,69,58,.18);
    --c-fill: #333336;
    --c-fill-hover: #3d3d42;
    --c-fill-fg: #f5f5f7;
    --c-seg: rgba(120,120,128,.26);
    --c-header: rgba(10,10,12,.72);
    --c-shadow-1: 0 0 0 1px rgba(255,255,255,.03);
    --c-shadow-2: 0 0 0 1px rgba(255,255,255,.08), 0 18px 48px rgba(0,0,0,.55);
    --c-shadow-tab: 0 1px 4px rgba(0,0,0,.45);
    --color-accent-tint: rgba(10,132,255,.25);
  }
}

/* ======================================================================
 * LAYER 2 — base
 * ==================================================================== */
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--color-bg); color: var(--color-text);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: var(--text-body); line-height: 1.55; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
main { max-width: 980px; margin: 0 auto; padding: 28px 22px 80px; }
a { color: var(--color-accent); text-decoration: none; }
a:hover { text-decoration: underline; }
h1 { font-size: var(--text-h1); line-height: 1.2; font-weight: 700; letter-spacing: -.02em; margin: 6px 0 10px; }
h2 { font-size: var(--text-title); font-weight: 600; letter-spacing: -.01em; margin: 0 0 6px; }
h3 { font-size: var(--text-body); font-weight: 600; margin: 18px 0 8px; }
p { margin: 8px 0; }
.mono { font-family: var(--mono); font-size: var(--text-13); }
.muted { color: var(--color-text-2); font-size: var(--text-13); }

/* header — translucent, blurred, sticky (macOS nav bar) */
header.site { position: sticky; top: 0; z-index: 50;
  background: var(--color-header-bg);
  -webkit-backdrop-filter: saturate(180%) blur(20px); backdrop-filter: saturate(180%) blur(20px);
  border-bottom: 1px solid var(--color-sep); }
header.site nav { max-width: 980px; margin: 0 auto; padding: 10px 22px;
  display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
header.site nav a { color: var(--color-text-2); font-size: 14px; padding: 6px 10px; border-radius: var(--r-xs);
  transition: color .18s var(--ease), background .18s var(--ease); }
header.site nav a:hover { color: var(--color-text); background: var(--seg); text-decoration: none; }
header.site nav a:first-child { font-weight: 700; color: var(--color-text); margin-right: 10px; }
header.site nav > form { margin-left: auto; }

/* ======================================================================
 * LAYER 3 — components
 * ==================================================================== */

/* Button — kinds: (default) secondary / primary / danger / ghost; sizes: md / sm */
button, .btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 40px; padding: 0 18px; border: 0; border-radius: var(--r-sm);
  background: var(--color-btn); color: var(--color-btn-fg); font: inherit; font-size: 14px; font-weight: 500;
  cursor: pointer; user-select: none; -webkit-user-select: none; white-space: nowrap;
  transition: background .18s var(--ease), transform .1s var(--ease), opacity .18s var(--ease); }
button:hover { background: var(--color-btn-hover); text-decoration: none; }
button:active { transform: scale(.97); }
button:disabled { opacity: .45; cursor: default; transform: none; pointer-events: none; }
button.primary { background: var(--color-accent); color: #fff; }
button.primary:hover { background: var(--color-accent-press); }
button.danger { background: var(--color-danger); color: #fff; }
button.danger:hover { filter: brightness(.92); }
button.ghost { background: transparent; color: var(--color-accent); }
button.ghost:hover { background: var(--color-accent-tint); }
button.sm { min-height: 30px; padding: 0 12px; font-size: var(--text-13); border-radius: var(--r-xs); }

/* Field — labeled control primitive */
input, select, textarea { font: inherit; font-size: var(--text-body); color: var(--color-text);
  background: var(--color-field); border: 1px solid transparent; border-radius: var(--r-sm);
  min-height: 40px; padding: 8px 14px; min-width: 0;
  transition: border-color .18s var(--ease), background .18s var(--ease), box-shadow .18s var(--ease); }
textarea { padding: 12px 14px; line-height: 1.5; }
input::placeholder, textarea::placeholder { color: var(--color-text-3); }
input:focus, select:focus, textarea:focus { outline: none; background: var(--color-surface);
  border-color: var(--color-accent); box-shadow: 0 0 0 4px var(--color-accent-tint); }
input[type="checkbox"] { min-height: 0; width: 16px; height: 16px; padding: 0; accent-color: var(--color-accent); }
input[type="number"] { font-variant-numeric: tabular-nums; }
button:focus-visible, a:focus-visible, [tabindex]:focus-visible { outline: none; box-shadow: 0 0 0 4px var(--color-accent-tint); }

.field { display: flex; flex-direction: column; gap: 6px; flex: 1 1 170px; min-width: 0; }
.field > label { font-size: var(--text-sm); font-weight: 600; color: var(--color-text-2); letter-spacing: .01em; }
.field > .hint { font-size: var(--text-sm); color: var(--color-text-3); }
.field.slim { flex: 0 1 120px; }
.field.wide { flex: 1 1 100%; }
.form-row { display: flex; gap: var(--sp-3); flex-wrap: wrap; align-items: flex-end; }
.form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; }
.form-actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-top: 14px; }

/* Card */
.card { background: var(--color-surface); border: 1px solid var(--color-sep); border-radius: var(--r-lg);
  box-shadow: var(--shadow-1); padding: 22px; margin: var(--sp-4) 0; }
.card > h2:first-child { margin-top: 0; }
.card > .sub { margin: 0 0 var(--sp-4); font-size: var(--text-13); color: var(--color-text-2); }
.card.danger { border-color: var(--color-danger-tint); }
.card.danger > h2 { color: var(--color-danger); }

/* Segmented tabs */
#tabs { display: flex; flex-wrap: wrap; gap: 2px; background: var(--seg);
  border-radius: var(--r-md); padding: 3px; margin: 18px 0; width: fit-content; max-width: 100%; }
.tab { min-height: 34px; padding: 0 16px; border-radius: 9px; background: transparent;
  color: var(--color-text-2); font-size: 13.5px; font-weight: 500; }
a.tab { display: inline-flex; align-items: center; text-decoration: none; }
.tab:hover { color: var(--color-text); background: transparent; }
.tab.active { background: var(--color-surface); color: var(--color-text); font-weight: 600; box-shadow: var(--shadow-tab); }

/* Table */
.table-wrap { overflow-x: auto; border: 1px solid var(--color-sep); border-radius: var(--r-md);
  margin: var(--sp-3) 0; background: var(--color-surface); }
.table-wrap table { margin: 0; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 9px 14px; font-size: var(--text-13); white-space: nowrap; }
th { font-size: var(--text-xs); font-weight: 600; text-transform: uppercase; letter-spacing: .05em;
  color: var(--color-text-2); background: var(--color-field); position: sticky; top: 0; z-index: 1; }
td { border-top: 1px solid var(--color-sep); overflow-wrap: anywhere; }
table tr:hover td { background: var(--seg); }
td.actions { display: flex; gap: 6px; align-items: center; }
td.empty-row { color: var(--color-text-3); text-align: center; padding: 22px; }

/* Badge + chip */
.chip { font-family: var(--mono); font-size: var(--text-sm); background: var(--seg);
  border-radius: 7px; padding: 2px 8px; display: inline-block; }
.badge-ok, .badge-bad { display: inline-flex; align-items: center; padding: 2px 10px;
  border-radius: var(--r-full); font-size: var(--text-sm); font-weight: 600; white-space: nowrap; }
.badge-ok { color: var(--color-ok); background: var(--color-ok-tint); }
.badge-bad { color: var(--color-danger); background: var(--color-danger-tint); }

/* Stat cards */
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: var(--sp-3); margin: 18px 0; }
.stat { background: var(--color-surface); border: 1px solid var(--color-sep); border-radius: 14px;
  padding: var(--sp-4) 18px; box-shadow: var(--shadow-1); min-width: 0; }
.stat b { display: block; font-size: 22px; font-weight: 700; letter-spacing: -.02em;
  margin-bottom: 2px; overflow: hidden; text-overflow: ellipsis; }
.stat .lbl { font-size: var(--text-sm); color: var(--color-text-2); }
.stat b.mail { font-family: var(--mono); font-size: 14px; font-weight: 500; }

/* Banner (inline result feedback) */
.banner { border-radius: var(--r-md); padding: 10px 16px; font-size: 14px; margin: 14px 0 0; display: none;
  overflow-wrap: anywhere; }
.banner.show { display: block; animation: toast-in .25s var(--ease); }
.banner.ok { background: var(--color-ok-tint); color: var(--color-ok); font-weight: 500; }
.banner.err { background: var(--color-danger-tint); color: var(--color-danger); font-weight: 500; }
.banner.info { background: var(--color-accent-tint); color: var(--color-accent); font-weight: 500; }

/* Toast (overlay feedback; aria-live host created by client kit) */
#toaster { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); z-index: 1000;
  display: flex; flex-direction: column; gap: 8px; align-items: center; pointer-events: none; width: max-content; max-width: 96vw; }
.toast { pointer-events: auto; background: rgba(30,30,32,.94); color: #f5f5f7;
  padding: 10px 18px; border-radius: var(--r-md); font-size: 14px; box-shadow: var(--shadow-2);
  max-width: 92vw; overflow-wrap: anywhere; animation: toast-in .32s var(--ease); }
.toast.err { background: rgba(214,49,41,.95); color: #fff; }

/* Dialog — native <dialog>, iOS alert layout */
dialog.dlg { border: 0; padding: 0; background: var(--color-surface); color: var(--color-text);
  border-radius: var(--r-lg); width: min(92vw, 380px); box-shadow: var(--shadow-2); }
dialog.dlg::backdrop { background: rgba(0,0,0,.42);
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
dialog.dlg:not([open]) { display: none; }
.dlg-body { padding: 22px 22px 8px; }
.dlg-title { font-size: var(--text-lg); font-weight: 600; text-align: center; margin: 0 0 6px; }
.dlg-msg { font-size: 13.5px; color: var(--color-text-2); text-align: center; margin: 0 0 12px; overflow-wrap: anywhere; }
.dlg-input { width: 100%; margin: 4px 0 12px; }
.dlg-actions { display: flex; border-top: 1px solid var(--color-sep); }
.dlg-actions button { flex: 1; background: transparent; border-radius: 0; min-height: 46px;
  font-size: var(--text-lg); font-weight: 500; color: var(--color-accent); border-left: 1px solid var(--color-sep); padding: 0 8px; }
.dlg-actions button:first-child { border-left: 0; }
.dlg-actions button:hover { background: var(--seg); }
.dlg-actions button.ok-bold { font-weight: 600; }
.dlg-actions button.danger { background: transparent; color: var(--color-danger); font-weight: 600; }

/* Landing hero + search pill */
.hero { text-align: center; padding: 44px 0 10px; }
.hero h1 { font-size: var(--text-hero); margin-bottom: 6px; }
.hero .sub { color: var(--color-text-2); margin: 0 0 26px; }
.searchbar { display: flex; gap: 8px; align-items: center;
  background: var(--color-surface); border: 1px solid var(--color-sep); border-radius: var(--r-full);
  padding: 6px 6px 6px 20px; box-shadow: var(--shadow-1); max-width: 580px; margin: 0 auto; }
.searchbar input { background: transparent; border: 0; flex: 1; min-width: 60px; }
.searchbar input:focus { box-shadow: none; background: transparent; }
.searchbar select { background: transparent; border: 0; min-height: 38px; max-width: 150px; }
.searchbar select:focus { box-shadow: none; background: transparent; }
.searchbar button { border-radius: var(--r-full); min-height: 38px; }

/* Auth card (login) */
.auth-wrap { max-width: 420px; margin: 44px auto 0; }
.auth-card { padding: 30px 26px; text-align: center; }
.auth-brand { font-size: 22px; font-weight: 700; letter-spacing: -.01em; }
.auth-card .field { text-align: left; margin: 18px 0 6px; }
.oauth-btn { width: 100%; min-height: 46px; margin-top: 10px; font-size: var(--text-lg); }
.oauth-btn svg { width: 18px; height: 18px; fill: currentColor; flex: none; }

/* Setup wizard stepper */
.steps { margin: 6px 0 4px; }
.step-item { display: flex; align-items: center; gap: var(--sp-3); padding: 10px 4px;
  border-bottom: 1px solid var(--color-sep); font-size: 14px; color: var(--color-text-2); }
.step-item:last-child { border-bottom: 0; }
.step-item .dot { width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center;
  justify-content: center; font-size: var(--text-sm); background: var(--seg); color: var(--color-text-2);
  flex: none; font-family: var(--mono); }
.step-item.done { color: var(--color-text); }
.step-item.done .dot { background: var(--color-ok-tint); color: var(--color-ok); }
.step-item.current { color: var(--color-text); font-weight: 600; }
.step-item.current .dot { background: var(--color-accent-tint); color: var(--color-accent); font-weight: 700; }

/* Motion + responsive */
@keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes toast-in { from { opacity: 0; transform: translateY(-10px) scale(.96); } to { opacity: 1; transform: none; } }
@keyframes dlg-in { from { opacity: 0; transform: scale(.94); } to { opacity: 1; transform: none; } }
dialog.dlg[open] { animation: dlg-in .22s var(--ease); }
@media (max-width: 640px) {
  main { padding: 20px 16px 64px; }
  h1 { font-size: 24px; }
  .hero h1 { font-size: 26px; }
  .form-row .field { flex: 1 1 100%; }
  .field.slim { flex: 1 1 100%; }
}
@media (prefers-reduced-motion: reduce) {
  * { animation: none !important; transition: none !important; }
}
`;

export function layout(opts: { brand: string; locale: Locale; body: string; nav?: string; title?: string }): string {
  const t = DICTS[opts.locale];
  const nav = opts.nav ?? `<a href="/">${esc(opts.brand)}</a>`;
  return `<!doctype html>
<html lang="${opts.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<title>${esc(opts.title ?? opts.brand)} — ${esc(t.tagline)}</title>
<style>${TOKENS}</style>
</head>
<body>
<header class="site"><nav>${nav}</nav></header>
<main>${opts.body}</main>
</body>
</html>`;
}

/* ======================================================================
 * SSR component kit — reusable composition primitives for views.
 * ==================================================================== */

export function card(inner: string, opts?: { danger?: boolean; sub?: string; title?: string }): string {
  const head = opts?.title ? `<h2>${esc(opts.title)}</h2>` : "";
  const sub = opts?.sub ? `<p class="sub">${esc(opts.sub)}</p>` : "";
  return `<div class="card${opts?.danger ? " danger" : ""}">${head}${sub}${inner}</div>`;
}

export function statCard(value: string, label: string, opts?: { id?: string; cls?: string }): string {
  const id = opts?.id ? ` id="${esc(opts.id)}"` : "";
  const cls = opts?.cls ? ` class="${esc(opts.cls)}"` : "";
  return `<div class="stat"><b${id}${cls}>${esc(value)}</b><span class="lbl">${esc(label)}</span></div>`;
}

export function field(label: string, control: string, opts?: { hint?: string; slim?: boolean; wide?: boolean; forId?: string }): string {
  const cls = `field${opts?.slim ? " slim" : ""}${opts?.wide ? " wide" : ""}`;
  // programmatically associate label ↔ control (placeholders are not labels):
  // explicit forId wins; otherwise pick up the control's own id attribute.
  const autoId = opts?.forId ?? /id="([^"]+)"/.exec(control)?.[1];
  const lab = autoId ? `<label for="${esc(autoId)}">${esc(label)}</label>` : `<label>${esc(label)}</label>`;
  const hint = opts?.hint ? `<span class="hint">${esc(opts.hint)}</span>` : "";
  return `<div class="${cls}">${lab}${control}${hint}</div>`;
}

export function btn(
  label: string,
  opts?: { kind?: "primary" | "danger" | "ghost" | "sm"; onclick?: string; id?: string; type?: string; title?: string; hidden?: boolean },
): string {
  const cls = opts?.kind ? ` class="${opts.kind}"` : "";
  const id = opts?.id ? ` id="${esc(opts.id)}"` : "";
  const oc = opts?.onclick ? ` onclick="${esc(opts.onclick)}"` : "";
  const type = opts?.type ? ` type="${opts.type}"` : "";
  const title = opts?.title ? ` title="${esc(opts.title)}"` : "";
  const hidden = opts?.hidden ? " hidden" : "";
  return `<button${id}${cls}${oc}${type}${title}${hidden}>${esc(label)}</button>`;
}

export function badge(text: string, kind: "ok" | "bad"): string {
  return `<span class="badge-${kind}">${esc(text)}</span>`;
}

export function banner(id: string, kind: "ok" | "err" | "info" = "info", text = ""): string {
  return `<div class="banner ${kind}" id="${esc(id)}"${text ? "" : " aria-live=\"polite\""}>${esc(text)}</div>`;
}

export function tableWrap(id: string, inner = ""): string {
  return `<div class="table-wrap"><table id="${esc(id)}">${inner}</table></div>`;
}

export function segmentedTabs(id: string, tabs: { key: string; label: string }[]): string {
  return `<div id="${esc(id)}" role="tablist">${tabs
    .map((x) => `<button class="tab" role="tab" data-tab="${esc(x.key)}">${esc(x.label)}</button>`)
    .join("")}</div>`;
}
