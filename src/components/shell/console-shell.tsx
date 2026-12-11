"use client";

/**
 * ConsoleShell — canonical shadcn dashboard layout: SidebarProvider +
 * AppSidebar (icon nav, active via usePathname) + SidebarInset header with
 * SidebarTrigger and breadcrumb. Used by both /dashboard and /admin.
 */

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Globe, Network, Users, ArrowLeftRight, UserCircle,
  Gauge, ReceiptText, IdCard, Ticket, ShieldAlert, ScrollText, Layers, Settings,
  type LucideIcon,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger,
} from "@/components/ui/sidebar";
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SignOutButton } from "@/components/sign-out-button";

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  globe: Globe,
  network: Network,
  users: Users,
  transfers: ArrowLeftRight,
  account: UserCircle,
  gauge: Gauge,
  receipt: ReceiptText,
  idcard: IdCard,
  ticket: Ticket,
  shield: ShieldAlert,
  scroll: ScrollText,
  layers: Layers,
  settings: Settings,
};

export type ShellNavItem = { href: string; label: string; icon: string };
export type ShellNavGroup = { label: string; items: ShellNavItem[] };

export interface ShellProps {
  children?: React.ReactNode;
  brand: string;
  groups: ShellNavGroup[];
  rootHref: string;
  rootLabel: string;
  user: { email: string; role: string };
  signOutLabel: string;
}

export function ConsoleShell({ children, brand, groups, rootHref, rootLabel, user, signOutLabel }: ShellProps) {
  const pathname = usePathname();
  const flat = React.useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const current = flat.find((i) => i.href === pathname);

  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="lg" asChild>
                <Link href="/">
                  <div className="flex size-8 items-center justify-center rounded-md bg-brand text-brand-foreground">
                    <Globe className="size-4" />
                  </div>
                  <span className="truncate font-semibold">{brand}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          {groups.map((group) => (
            <SidebarGroup key={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const Icon = ICONS[item.icon] ?? Globe;
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton asChild isActive={pathname === item.href} tooltip={item.label}>
                          <Link href={item.href}>
                            <Icon />
                            <span>{item.label}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <SidebarMenuItem>
              <div className="flex items-center gap-2 rounded-md px-2 py-1.5">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold uppercase">
                  {user.email.slice(0, 2)}
                </div>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-xs font-medium">{user.email}</p>
                  <p className="text-[11px] text-muted-foreground">{user.role}</p>
                </div>
              </div>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SignOutButton label={signOutLabel} />
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/75 backdrop-blur-xl [backdrop-filter:saturate(180%)_blur(20px)] sticky top-0 z-30 px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-1 !h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                {current ? <BreadcrumbLink asChild><Link href={rootHref}>{rootLabel}</Link></BreadcrumbLink> : <BreadcrumbPage>{rootLabel}</BreadcrumbPage>}
              </BreadcrumbItem>
              {current && (
                <>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage>{current.label}</BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              )}
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <main className="flex-1 p-4 md:p-6">
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
