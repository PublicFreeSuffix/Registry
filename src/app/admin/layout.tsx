import { redirect } from "next/navigation";
import { getServices, requireSession, isAdmin, currentLocale } from "@/lib/server";
import { dict } from "@/lib/i18n";
import { SettingKeys } from "@/modules/settings/service";
import { ConsoleShell, type ShellNavGroup } from "@/components/shell/console-shell";
import { adminNavItems } from "@/components/shell/nav-items";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const s = await getServices();
  const user = await requireSession(s);
  if (!isAdmin(user)) redirect("/dashboard");
  const t = dict(await currentLocale());
  const brand = (await s.settings.get(SettingKeys.brandName)) ?? "Registry";

  const groups: ShellNavGroup[] = [
    {
      label: "Console",
      items: [
        { href: "/dashboard", label: t.dashboard, icon: "dashboard" },
        { href: "/dashboard/domains", label: t.myDomains, icon: "globe" },
        { href: "/dashboard/holders", label: t.holders, icon: "users" },
        { href: "/dashboard/account", label: t.account, icon: "account" },
      ],
    },
    { label: "Admin", items: adminNavItems() },
  ];

  return (
    <ConsoleShell
      brand={brand}
      groups={groups}
      rootHref="/admin"
      rootLabel="Admin console"
      user={{ email: user.email, role: user.role }}
      signOutLabel={t.signOut}
    >
      {children}
    </ConsoleShell>
  );
}
