import type { ShellNavItem } from "./console-shell";

/** Admin section navigation shared by the console & admin shells. */
export function adminNavItems(): ShellNavItem[] {
  return [
    { href: "/admin", label: "Overview", icon: "gauge" },
    { href: "/admin/users", label: "Users", icon: "users" },
    { href: "/admin/domains", label: "Domains", icon: "globe" },
    { href: "/admin/zones", label: "Zones", icon: "network" },
    { href: "/admin/orders", label: "Orders", icon: "receipt" },
    { href: "/admin/holders", label: "Holders", icon: "idcard" },
    { href: "/admin/invites", label: "Invites", icon: "ticket" },
    { href: "/admin/abuse", label: "Abuse", icon: "shield" },
    { href: "/admin/audit", label: "Audit", icon: "scroll" },
    { href: "/admin/suffixes", label: "Suffixes", icon: "layers" },
    { href: "/admin/settings", label: "Settings", icon: "settings" },
  ];
}
