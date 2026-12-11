/**
 * src/lib/legal.ts — templated legal & policy documents.
 *
 * Content is locale-aware: every document ships complete English and Chinese
 * versions; other locales fall back to English (the portal's documented
 * fallback language). Placeholders — {{brand}}, {{portalUrl}}, {{contactEmail}},
 * {{abuseEmail}}, {{forum}}, {{telegram}} — are substituted at render time from
 * portal settings, so a whitelabel deployment needs no code edits.
 */

export type LegalBlock =
  | { h: string }
  | { p: string }
  | { li: string[] };

export type LegalSlug = "faq" | "terms" | "privacy" | "acceptable-use" | "whois-policy" | "transfer-policy";

export const LEGAL_SLUGS: LegalSlug[] = ["faq", "terms", "privacy", "acceptable-use", "whois-policy", "transfer-policy"];

export function isLegalSlug(x: string): x is LegalSlug {
  return (LEGAL_SLUGS as string[]).includes(x);
}

/** Substitution values sourced from portal settings at render time. */
export interface LegalVars {
  brand: string;
  portalUrl: string;
  contactEmail: string;
  abuseEmail: string;
  forum: string;
  telegram: string;
}

export function renderVars(text: string, vars: LegalVars): string {
  return text
    .replaceAll("{{brand}}", vars.brand)
    .replaceAll("{{portalUrl}}", vars.portalUrl)
    .replaceAll("{{contactEmail}}", vars.contactEmail)
    .replaceAll("{{abuseEmail}}", vars.abuseEmail)
    .replaceAll("{{forum}}", vars.forum)
    .replaceAll("{{telegram}}", vars.telegram);
}

const TERMS_EN: LegalBlock[] = [
  { h: "1. Acceptance of terms" },
  { p: "By accessing {{portalUrl}} or registering a name through {{brand}} (the \u201cPortal\u201d), you agree to these Terms of Service, the Acceptable Use Policy, the Privacy Policy, the WHOIS & Verification Policy and the Transfer Policy, each incorporated by reference. If you do not agree, do not use the Portal." },
  { h: "2. Eligibility and accounts" },
  { p: "Registration requires an authenticated account through a supported OAuth provider and, where enabled, a valid invitation code. You must be legally permitted to enter into these terms in your jurisdiction and provide accurate registration data at all times." },
  { h: "3. WHOIS contact data" },
  { p: "Every registered name must be attached to a verified WHOIS holder profile. You agree to (a) supply accurate, complete and current contact data; (b) keep it verified by responding to periodic verification windows sent to the holder mailbox; (c) understand that unverified data leads to WHOIS hold or suspension as described in the WHOIS & Verification Policy." },
  { h: "4. Points balance" },
  { p: "Registrations, renewals and optional services are paid from a prepaid points balance. Points are not legal tender, accrue no interest and are non-transferable outside the documented intra-portal name-transfer flow. Balances are non-refundable except where mandatory law provides otherwise." },
  { h: "5. Registration, renewal and expiry" },
  { p: "Names are registered for a term of years per the published price schedule. Renewals are accepted from 1 to 36 months. Expired names enter a hold window during which they can be revived by renewal; after the hold window a name is released and enters a 365-day cooldown during which no re-registration is possible." },
  { h: "6. Suspension and termination" },
  { p: "Names or accounts may be suspended or terminated, at the discretion of {{brand}} or the registry operator, for violation of these terms or the Acceptable Use Policy, for payment anomalies, or to comply with law or registry policy. Suspended names remain renewable where policy allows." },
  { h: "7. Availability of service" },
  { p: "The Portal is provided on an \u201cas is\u201d and \u201cas available\u201d basis without warranties of any kind, express or implied. We do not warrant uninterrupted or error-free operation. To the maximum extent permitted by law, {{brand}} is not liable for indirect, incidental or consequential damages, nor for lost data, profits or business opportunities." },
  { h: "8. Indemnification" },
  { p: "You agree to indemnify and hold harmless {{brand}}, the registry operator and their personnel from claims arising out of your registration or use of a name, your data, or your breach of these terms." },
  { h: "9. Changes" },
  { p: "These terms may be updated from time to time. Material changes are announced on the Portal. Continued use after the effective date constitutes acceptance." },
  { h: "10. Contact" },
  { p: "General inquiries: {{contactEmail}}. Abuse reports: {{abuseEmail}}. Community: {{forum}} and {{telegram}}." },
];

const TERMS_ZH: LegalBlock[] = [
  { h: "一、条款接受" },
  { p: "访问 {{portalUrl}} 或通过 {{brand}}（下称\u201c本门户\u201d）注册域名，即表示你同意本服务条款、可接受使用政策、隐私政策、WHOIS 与验证政策以及过户政策（均以引用方式并入）。如不同意，请勿使用本门户。" },
  { h: "二、资格与账户" },
  { p: "注册需通过受支持的 OAuth 提供商完成实名账户认证，并在启用时持有有效邀请码。你须在所在司法辖区具备订立本条款的法律资格，并始终提供准确的注册数据。" },
  { h: "三、WHOIS 联系数据" },
  { p: "每个注册域名必须关联经过验证的 WHOIS 持有人资料。你同意：(a) 提供准确、完整且最新的联系数据；(b) 及时响应发送至持有人邮箱的周期性验证窗口以保持验证状态；(c) 知悉未验证数据将按 WHOIS 与验证政策导致 WHOIS hold 或停用。" },
  { h: "四、积分余额" },
  { p: "注册、续费及可选服务从预付积分余额中扣付。积分不是法定货币、不计息，除文档化的门户内域名过户流程外不可转让。除法律强制规定外，余额不予退还。" },
  { h: "五、注册、续费与到期" },
  { p: "域名按公布的价目表按年注册。续费支持 1–36 个月。到期域名进入保留期，期间可续费复活；保留期结束即被释放并进入 365 天冷却期，冷却期内任何人都无法重新注册。" },
  { h: "六、停用与终止" },
  { p: "如违反本条款或可接受使用政策、出现支付异常，或为遵守法律与注册局政策，{{brand}} 或注册局运营方可自行决定停用或终止域名或账户。政策允许范围内，被停用域名仍可续费。" },
  { h: "七、服务可用性" },
  { p: "本门户按\u201c现状\u201d与\u201c可用\u201d基础提供，不作任何明示或默示担保。我们不保证服务不间断或无错误。在法律允许的最大范围内，{{brand}} 对间接、附带或后果性损害以及数据、利润或商机的损失不承担责任。" },
  { h: "八、赔偿" },
  { p: "你同意就因你的域名注册或使用、你的数据或违反本条款引起的索赔，向 {{brand}}、注册局运营方及其人员作出赔偿并使其免受损害。" },
  { h: "九、条款变更" },
  { p: "本条款可能不时更新。重大变更将在门户上公告。生效日期后继续使用即视为接受。" },
  { h: "十、联系方式" },
  { p: "一般咨询：{{contactEmail}}。滥用举报：{{abuseEmail}}。社区：{{forum}} 与 {{telegram}}。" },
];

const PRIVACY_EN: LegalBlock[] = [
  { h: "1. Who we are" },
  { p: "{{brand}} operates the Portal at {{portalUrl}}. Contact: {{contactEmail}}; abuse: {{abuseEmail}}. We act as controller for account and portal-operation data, and as processor for registry-level data flows." },
  { h: "2. Data we process" },
  { li: [
    "Account identity from your OAuth provider (identifier, email, display name);",
    "WHOIS holder profiles you create (name, email, and any fields you choose to provide);",
    "Operational and security logs (requests, rate-limiting counters, audit trail);",
    "Abuse reports, including a hashed reporter IP (we never store the raw reporter IP).",
  ] },
  { h: "3. Why we process it (legal bases)" },
  { li: [
    "Contract — registration, renewal, DNS, transfers and account management;",
    "Legitimate interests — security, abuse prevention, rate-limiting, service integrity;",
    "Legal obligation — registry policy compliance and verification windows;",
    "Consent — optional preference cookies (see the Cookie Policy section below).",
  ] },
  { h: "4. WHOIS publication" },
  { p: "Holder data of registered names is published in WHOIS output per the registry\u2019s redaction policy; public feed surfaces on the Portal apply display masks. You cannot opt out of registry-level publication of the required data elements." },
  { h: "5. Cookies and consent" },
  { p: "Essential cookies (session, CSRF, security) are always active as they are necessary to provide the service. Optional preference cookies (language, interface) are only set after you consent through the cookie banner. You can review or withdraw consent at any time via \u201cCookie settings\u201d in the footer; withdrawal does not affect prior lawful processing." },
  { h: "6. Retention" },
  { p: "Account and holder data are kept while the account is active. Audit entries and abuse records are retained for the period required by registry policy. On account decommission (available once no domains are held) the profile is anonymized." },
  { h: "7. Your rights" },
  { p: "Subject to your jurisdiction (including GDPR): access, rectification, erasure, restriction, portability and objection. Exercise via {{contactEmail}}. You also have the right to lodge a complaint with your supervisory authority." },
  { h: "8. International transfers" },
  { p: "Data may be processed in countries other than yours. Where required, transfers rely on appropriate safeguards such as adequacy decisions or standard contractual clauses." },
  { h: "9. No direct email from the Portal" },
  { p: "The Portal itself sends no email. Lifecycle notices (verification, expiry, transfer) are delivered by the registry to the holder mailbox on file." },
];

const PRIVACY_ZH: LegalBlock[] = [
  { h: "一、我们是谁" },
  { p: "{{brand}} 运营 {{portalUrl}} 门户。联系方式：{{contactEmail}}；滥用举报：{{abuseEmail}}。对账户与门户运营数据我们是控制者，对注册局级数据流转我们是处理者。" },
  { h: "二、我们处理的数据" },
  { li: [
    "来自 OAuth 提供商的账户身份（标识符、邮箱、显示名）；",
    "你创建的 WHOIS 持有人资料（姓名、邮箱及你选择提供的字段）；",
    "运营与安全日志（请求、限流计数器、审计轨迹）；",
    "滥用举报，含举报者 IP 的哈希值（我们从不保存举报者原始 IP）。",
  ] },
  { h: "三、处理目的与法律依据" },
  { li: [
    "合同履行——注册、续费、DNS、过户与账户管理；",
    "正当利益——安全、滥用防护、限流、服务完整性；",
    "法律义务——注册局政策合规与验证窗口；",
    "同意——可选的偏好 Cookie（见下方 Cookie 政策章节）。",
  ] },
  { h: "四、WHOIS 公开" },
  { p: "已注册域名的持有人数据按注册局删改政策在 WHOIS 输出中公开；门户的公开信息流面采用显示掩码。注册局要求的必填字段无法选择退出公开。" },
  { h: "五、Cookie 与同意" },
  { p: "必要 Cookie（会话、CSRF、安全）始终启用，因其为提供服务所必需。可选偏好 Cookie（语言、界面）仅在经 Cookie 横幅同意后设置。你可以随时通过页脚\u201cCookie 设置\u201d查看或撤回同意；撤回不影响此前合法处理。" },
  { h: "六、保留期限" },
  { p: "账户与持有人数据在账户活跃期间保留。审计条目与滥用记录按注册局政策要求的期限保留。账户注销（名下无域名时可执行）后资料即匿名化。" },
  { h: "七、你的权利" },
  { p: "依你所在司法辖区（含 GDPR）：访问、更正、删除、限制、可携带与反对权。通过 {{contactEmail}} 行使。你也有权向你的监管机构投诉。" },
  { h: "八、跨境传输" },
  { p: "数据可能在你的所在国之外处理。在需要时，传输依赖充分性认定或标准合同条款等适当保障。" },
  { h: "九、门户不直接发送邮件" },
  { p: "门户本身不发送任何邮件。生命周期通知（验证、到期、过户）由注册局发送至持有人邮箱。" },
];

const AUP_EN: LegalBlock[] = [
  { h: "1. Scope" },
  { p: "This Acceptable Use Policy governs all use of names registered through {{brand}}. Violations lead to suspension or termination of the name and/or account." },
  { h: "2. Prohibited uses" },
  { li: [
    "Unlawful activity under applicable local, national or international law;",
    "Malware distribution, phishing, botnet command-and-control, or credential theft;",
    "Spam, unsolicited bulk messaging, or misleading advertising;",
    "Child sexual abuse material or content endangering minors (zero tolerance; immediate suspension and law-enforcement referral);",
    "Fraud, impersonation of others or of brands without rights, or deceptive domain practices (typo-squatting, homoglyph abuse);",
    "Distribution of content that incites violence, terrorism or hatred;",
    "Circumventing or attacking the Portal or registry infrastructure (rate-limit evasion, vulnerability scanning without authorization).",
  ] },
  { h: "3. Reporting" },
  { p: "Report violations via the abuse form or to {{abuseEmail}}. Reports are tracked with a hashed reporter IP and receive a lookup code. We investigate promptly; names violating this policy are suspended pending resolution." },
  { h: "4. Appeals" },
  { p: "A suspended holder may appeal via {{abuseEmail}} with the ticket lookup code. Suspensions for illegal content are not subject to restoration." },
];

const AUP_ZH: LegalBlock[] = [
  { h: "一、适用范围" },
  { p: "本可接受使用政策适用于通过 {{brand}} 注册的域名的一切使用行为。违规将导致域名和/或账户被停用或终止。" },
  { h: "二、禁止行为" },
  { li: [
    "违反适用的地方、国家或国际法律的非法活动；",
    "恶意软件传播、钓鱼、僵尸网络控制或凭据窃取；",
    "垃圾邮件、未经请求的批量消息或误导性广告；",
    "儿童性虐待材料或危害未成年人的内容（零容忍；立即停用并移交执法机关）；",
    "欺诈、冒充他人或无权利冒用品牌、欺骗性域名行为（错拼抢注、同形异义字滥用）；",
    "传播煽动暴力、恐怖主义或仇恨的内容；",
    "规避或攻击门户或注册局基础设施（绕过限流、未授权漏洞扫描）。",
  ] },
  { h: "三、举报" },
  { p: "通过滥用举报表单或 {{abuseEmail}} 举报违规行为。举报以哈希后的举报者 IP 记录并返回查询码。我们将及时调查；违反本政策的域名在处理期间被停用。" },
  { h: "四、申诉" },
  { p: "被停用的持有人可携带工单查询码通过 {{abuseEmail}} 申诉。因违法内容被停用的域名不予恢复。" },
];

const WHOIS_EN: LegalBlock[] = [
  { h: "1. Holder profiles" },
  { p: "Every registration attaches a WHOIS holder profile maintained by you through the Portal. Data must remain accurate; changes take effect at the registry at the next provisioning pass." },
  { h: "2. Verification windows" },
  { p: "The registry runs periodic verification windows: a verification link is mailed to the holder mailbox and must be confirmed before the deadline. Failure to verify puts the attached domains into WHOIS hold — delegation is stopped while the name remains renewable. Profiles that stay unverified block new registrations." },
  { h: "3. Publication and redaction" },
  { p: "WHOIS output follows the registry\u2019s redaction policy: required data elements are published, others may be redacted. Public feed surfaces in the Portal additionally mask holder-identifying strings." },
  { h: "4. Data changes" },
  { p: "If a holder mailbox becomes unreachable, update the profile immediately. Lifecycle notices that cannot be delivered may trigger the verification-failure flow above." },
];

const WHOIS_ZH: LegalBlock[] = [
  { h: "一、持有人资料" },
  { p: "每个注册域名都关联一个由你通过门户维护的 WHOIS 持有人资料。数据须保持准确；变更将在注册局下一次配置时生效。" },
  { h: "二、验证窗口" },
  { p: "注册局执行周期性验证窗口：验证链接会发送至持有人邮箱，须在截止时间前确认。未验证将使关联域名进入 WHOIS hold——解析被停止，但域名仍可续费。持续未验证的资料将阻止新注册。" },
  { h: "三、公开与删改" },
  { p: "WHOIS 输出遵循注册局删改政策：必填字段公开，其余可删改。门户的公开信息流面会额外对持有人身份字符串做掩码处理。" },
  { h: "四、数据变更" },
  { p: "如持有人邮箱不可达，请立即更新资料。无法送达的生命周期通知可能触发上述验证失败流程。" },
];

const TRANSFER_EN: LegalBlock[] = [
  { h: "1. Intra-portal transfers" },
  { p: "A current owner generates a one-time transfer code from the dashboard (shown once, valid 7 days). The recipient confirms with the code and their holder profile; ownership moves immediately and the registry contact (WHOIS) is rebound in the same flow." },
  { h: "2. Costs and cooldown" },
  { p: "Transfers are free of points. The 365-day release cooldown of a previously released name is unaffected by transfers." },
  { h: "3. Security" },
  { p: "Transfer codes are secrets: anyone holding a valid code can take ownership. Generate codes only for deliberate handovers and never share them through untrusted channels. Report fraudulent transfers immediately via the abuse form — {{abuseEmail}} — quoting the affected name." },
  { h: "4. Limits" },
  { p: "Suspended or banned accounts cannot initiate or receive transfers. Names under abuse investigation may be locked against transfer until the investigation closes." },
];

const TRANSFER_ZH: LegalBlock[] = [
  { h: "一、门户内过户" },
  { p: "现任所有者在控制台生成一次性过户码（仅显示一次，7 天有效）。接收方以过户码及其持有人资料确认后，所有权立即转移，注册局联系信息（WHOIS）在同流程中重新绑定。" },
  { h: "二、费用与冷却期" },
  { p: "过户不消耗积分。此前被释放域名的 365 天冷却期不受过户影响。" },
  { h: "三、安全" },
  { p: "过户码即凭据：任何持有效过户码者都可取得所有权。仅在明确移交意图时生成过户码，切勿通过不可信渠道分享。发现欺诈过户请立即通过滥用表单举报——{{abuseEmail}}——并注明受影响域名。" },
  { h: "四、限制" },
  { p: "被停用或封禁的账户不能发起或接收过户。处于滥用调查中的域名可能被锁定禁止过户，直至调查结束。" },
];

const FAQ_EN: LegalBlock[] = [
  { h: "How do I register a domain?" },
  { p: "Sign in with an invite code, add a WHOIS contact (holder), pick a name and confirm — points are charged and the name is live once the registry provisions the zone." },
  { h: "What is a holder?" },
  { p: "The WHOIS contact profile attached to your domains. Lifecycle notifications are delivered by the registry to the holder\u2019s mailbox — the Portal itself sends no email." },
  { h: "How do renewals work?" },
  { p: "Renew by months (1\u201336) from the dashboard; expired names inside the hold window revive automatically on renewal." },
  { h: "What happens on release?" },
  { p: "The name is soft-deleted at the registry and enters a 365-day cooldown during which nobody can re-register it." },
  { h: "How do transfers work?" },
  { p: "Generate a one-time transfer code in the dashboard, share it with the recipient; they confirm with the code and their holder profile. See the Transfer Policy for details." },
  { h: "Where can I get help?" },
  { p: "General questions: {{contactEmail}}. Abuse: {{abuseEmail}}. Community: {{forum}} and {{telegram}}." },
];

const FAQ_ZH: LegalBlock[] = [
  { h: "如何注册域名？" },
  { p: "使用邀请码登录，添加 WHOIS 联系人（持有人），选择名称并确认——积分扣付后，注册局配置区域，域名即生效。" },
  { h: "什么是持有人？" },
  { p: "关联到你域名的 WHOIS 联系资料。生命周期通知由注册局发送至持有人邮箱——门户本身不发送邮件。" },
  { h: "续费如何运作？" },
  { p: "在控制台按月续费（1–36 个月）；保留期内的到期域名在续费后自动复活。" },
  { h: "释放后会怎样？" },
  { p: "域名在注册局被软删除并进入 365 天冷却期，期间任何人都无法重新注册。" },
  { h: "过户如何操作？" },
  { p: "在控制台生成一次性过户码并交给接收方；对方以过户码及其持有人资料确认即可。详见过户政策。" },
  { h: "在哪里可以获得帮助？" },
  { p: "一般问题：{{contactEmail}}。滥用举报：{{abuseEmail}}。社区：{{forum}} 与 {{telegram}}。" },
];

const DOCS: Record<LegalSlug, Partial<Record<"en" | "zh", LegalBlock[]>>> = {
  terms: { en: TERMS_EN, zh: TERMS_ZH },
  privacy: { en: PRIVACY_EN, zh: PRIVACY_ZH },
  "acceptable-use": { en: AUP_EN, zh: AUP_ZH },
  "whois-policy": { en: WHOIS_EN, zh: WHOIS_ZH },
  "transfer-policy": { en: TRANSFER_EN, zh: TRANSFER_ZH },
  faq: { en: FAQ_EN, zh: FAQ_ZH },
};

/** Locale-aware doc lookup: complete en/zh, all other locales fall back to en. */
export function legalDoc(slug: LegalSlug, locale: string): LegalBlock[] {
  const perLocale = DOCS[slug]!;
  return perLocale[locale === "zh" ? "zh" : "en"] ?? perLocale.en!;
}
