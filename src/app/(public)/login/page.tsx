import { Card, CardContent } from "@/components/ui/card";
import { OAuthButtons } from "@/components/oauth-buttons";
import { getServices, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { SettingKeys } from "@/modules/settings/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ invite?: string; error?: string }> }) {
  const { invite, error } = await searchParams;
  const s = await getServices();
  const t = dict(await currentLocale());
  const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";
  const providers = s.oauthProviders.map((p) => p.name);
  const turnstileSiteKey = s.env.TURNSTILE_SITE_KEY ?? null;

  return (
    <div className="mx-auto mt-11 w-full max-w-md">
      <Card className="p-2">
        <CardContent className="pt-4 text-center">
          <div className="text-[22px] font-bold tracking-tight">{brand}</div>
          <p className="text-[13px] text-muted-foreground">{t.tagline}</p>
          {error && (
            <div className="mt-4 rounded-xl bg-[rgba(255,59,48,.12)] px-4 py-2.5 text-sm font-medium text-destructive" role="alert">
              {error}
            </div>
          )}
          <div className="mt-5">
            <OAuthButtons providers={providers} inviteCodeLabel={t.inviteCode + " · new accounts"} />
          </div>
          {turnstileSiteKey && (
            <>
              <div className="cf-turnstile mt-4 flex justify-center" data-sitekey={turnstileSiteKey} data-theme="auto" />
              <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer />
            </>
          )}
          <p className="mt-5 text-[13px] text-muted-foreground">
            New accounts require an invite code. Your WHOIS lifecycle mail is sent by the registry to the holder mailbox — the portal sends none.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
