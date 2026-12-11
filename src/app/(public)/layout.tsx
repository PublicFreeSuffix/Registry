import { SiteNav } from "@/components/site-nav";
import { DialogHost } from "@/components/dialog-host";
import { CookieConsent } from "@/components/cookie-consent";
import { currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";

/** Public pages share the top-nav shell; console pages use the sidebar shell. */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const locale = await currentLocale();
  const t = dict(locale);
  return (
    <>
      <SiteNav locale={locale} />
      <main className="mx-auto max-w-5xl px-5 pb-20 pt-7">
        <DialogHost>{children}</DialogHost>
      </main>
      <CookieConsent
        labels={{
          title: t.cookieTitle,
          notice: t.cookieNotice,
          acceptAll: t.cookieAcceptAll,
          reject: t.cookieReject,
          prefs: t.cookiePrefs,
          save: t.cookieSave,
          necessary: t.cookieNecessary,
          necessaryDesc: t.cookieNecessaryDesc,
          preferences: t.cookiePreferences,
          preferencesDesc: t.cookiePreferencesDesc,
          analytics: t.cookieAnalytics,
          analyticsDesc: t.cookieAnalyticsDesc,
        }}
      />
    </>
  );
}
