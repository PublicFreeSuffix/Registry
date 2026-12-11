import { SiteNav } from "@/components/site-nav";
import { DialogHost } from "@/components/dialog-host";
import { currentLocale } from "@/lib/server";

/** Public pages share the top-nav shell; console pages use the sidebar shell. */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const locale = await currentLocale();
  return (
    <>
      <SiteNav locale={locale} />
      <main className="mx-auto max-w-5xl px-5 pb-20 pt-7">
        <DialogHost>{children}</DialogHost>
      </main>
    </>
  );
}
