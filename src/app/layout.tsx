import type { Metadata } from "next";
import "./globals.css";
import { DialogHost } from "@/components/dialog-host";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: { default: "Registry", template: "%s — Registry" },
  description: "The whitelabel registry portal",
};

/** Sync the shadcn `.dark` class with the OS color scheme before paint. */
const themeInit = `document.documentElement.classList.toggle("dark", window.matchMedia("(prefers-color-scheme: dark)").matches)`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body>
        <DialogHost>{children}</DialogHost>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
