import type { Metadata } from "next";
import { Toaster } from "sonner";
import "./globals.css";
import { SiteNav } from "@/components/site-nav";
import { DialogHost } from "@/components/dialog-host";
import { currentLocale } from "@/lib/server";

export const metadata: Metadata = {
  title: { default: "Registry", template: "%s — Registry" },
  description: "The whitelabel registry portal",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await currentLocale();
  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <SiteNav locale={locale} />
        <main className="mx-auto max-w-5xl px-5 pb-20 pt-7"><DialogHost>{children}</DialogHost></main>
        <Toaster position="top-center" theme="system" />
      </body>
    </html>
  );
}
