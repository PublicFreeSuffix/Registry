/**
 * ui — server-side rendering kit: geotrus design tokens (docs/PLAN.md §1),
 * auto-escaping templates, en/zh i18n and the {brand} whitelabel convention.
 * Templates auto-escape; raw HTML injection is forbidden (docs/PLAN.md §6).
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

/* ------------------------------ geotrus tokens ------------------------------ */

export const TOKENS = `
:root {
  --paper: #f9f7f4;      /* warm paper */
  --card: #fcfbf9;
  --fg: #2a2724;
  --primary: #1c1a18;    /* near-black */
  --link: #145ec1;
  --border: #e4e0d8;
  --muted: #7a736a;
  --danger: #b3261e;
  --ok: #1a7f37;
  --radius: 10px;
  --radius-sm: 6px;
  --mono: ui-monospace, SFMono-Regular, Menlo, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #0a0a0a; --card: #141414; --fg: #ece8e2; --primary: #f5f2ec;
    --border: #262626; --muted: #9b948a; --link: #6ea8ff;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--fg);
  font-family: Inter, -apple-system, "Segoe UI", "PingFang SC", sans-serif; line-height: 1.55; }
main { max-width: 880px; margin: 0 auto; padding: 24px 20px 64px; }
header.site { display: flex; align-items: center; justify-content: space-between; padding: 20px; border-bottom: 1px solid var(--border); }
header.site a { color: var(--fg); text-decoration: none; }
header.site nav a { margin-left: 16px; color: var(--link); }
.card { background: var(--card); border: 1px inset var(--border); border-radius: var(--radius); padding: 20px; margin: 16px 0; }
.chip { font-family: var(--mono); font-size: 12px; border: 1px solid var(--border); border-radius: 7px; padding: 2px 8px; background: var(--card); }
button, .btn { background: var(--primary); color: var(--paper); border: 0; border-radius: var(--radius-sm);
  padding: 9px 16px; font-size: 14px; cursor: pointer; }
input, select { background: var(--card); color: var(--fg); border: 1px solid var(--border);
  border-radius: var(--radius-sm); padding: 9px 12px; font-size: 14px; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); font-size: 14px; }
.badge-ok { color: var(--ok); } .badge-bad { color: var(--danger); }
.muted { color: var(--muted); font-size: 13px; }
h1 { font-size: 26px; margin: 8px 0 16px; }
.stats { display: flex; gap: 12px; flex-wrap: wrap; }
.stat { background: var(--card); border: 1px inset var(--border); border-radius: var(--radius); padding: 14px 18px; }
.stat b { font-family: var(--mono); font-size: 20px; display: block; }
`;

export function layout(opts: { brand: string; locale: Locale; body: string; nav?: string }): string {
  const t = DICTS[opts.locale];
  const nav = opts.nav ?? `<a href="/">${esc(opts.brand)}</a>`;
  return `<!doctype html>
<html lang="${opts.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.brand)} — ${esc(t.tagline)}</title>
<style>${TOKENS}</style>
</head>
<body>
<header class="site"><nav>${nav}</nav></header>
<main>${opts.body}</main>
</body>
</html>`;
}
