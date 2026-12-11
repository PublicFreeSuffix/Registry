/** src/lib/i18n.ts — en/zh dictionaries + locale detection (moved out of ui.ts). */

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
    pricing: "Pricing",
    docs: "Docs",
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
    pricing: "定价",
    docs: "文档",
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

/** Public feed privacy mask: keep the first character, hide the rest (m***.etld). */
export function maskFqdn(fqdn: string): string {
  const i = fqdn.indexOf(".");
  if (i <= 0) return fqdn;
  return `${fqdn[0]!}***${fqdn.slice(i)}`;
}
