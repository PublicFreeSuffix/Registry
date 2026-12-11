import Link from "next/link";
import { getServices, getSessionUser, isAdmin } from "@/lib/server";
import { dict, type Locale } from "@/lib/i18n";
import { SettingKeys } from "@/modules/settings/service";
import { SignOutButton } from "./sign-out-button";
import { LanguageSwitcher } from "./language-switcher";
import { CookieSettingsButton } from "./cookie-consent";

export async function SiteNav({ locale }: { locale: Locale }) {
  const t = dict(locale);
  const s = await getServices();
  const [brand, wizardDone, user] = await Promise.all([
    s.settings.get(SettingKeys.brandName),
    s.settings.isWizardCompleted(),
    getSessionUser(s),
  ]);
  const admin = user && isAdmin(user);
  return (
    <header className="sticky top-0 z-50 border-b bg-background/75 backdrop-blur-xl [backdrop-filter:saturate(180%)_blur(20px)]">
      <nav className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-5 py-2.5">
        <Link href="/" className="mr-2.5 text-sm font-bold hover:bg-transparent">
          {brand ?? "Registry"}
        </Link>
        {wizardDone && (
          <Link href="/docs/faq" className="rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
            {t.docs}
          </Link>
        )}
        <span className="grow" />
        {wizardDone && <CookieSettingsButton label={t.cookieSettings} />}
        <LanguageSwitcher locale={locale} label={t.language} />
        {user ? (
          <>
            {admin && (
              <Link href="/admin" className="rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
                {t.admin} console
              </Link>
            )}
            <Link href="/dashboard" className="rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
              {t.dashboard}
            </Link>
            <SignOutButton label={t.signOut} />
          </>
        ) : (
          <Link href="/login" className="rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
            {t.signIn}
          </Link>
        )}
      </nav>
    </header>
  );
}
