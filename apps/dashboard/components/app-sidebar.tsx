"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Bot, LayoutGrid, LogOut, ShieldQuestion, Wrench } from "lucide-react";
import { SekiMark } from "@/components/seki-mark";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { api, useResource } from "@/lib/api";
import { useFeed, useThrottledVersion } from "@/lib/events";

export function AppSidebar({ operator }: { operator: string }) {
  const pathname = usePathname();
  const { connected } = useFeed();
  const version = useThrottledVersion(1000);
  const approvals = useResource(() => api.approvals("pending"), [version]);
  const tools = useResource(() => api.tools({ status: "pending" }), [version]);

  const nav = [
    { href: "/", label: "Overview", icon: LayoutGrid, count: undefined },
    {
      href: "/approvals",
      label: "Approvals",
      icon: ShieldQuestion,
      count: approvals.data?.approvals.length,
    },
    { href: "/sessions", label: "Sessions", icon: Activity, count: undefined },
    { href: "/tools", label: "Tool review", icon: Wrench, count: tools.data?.tools.length },
    { href: "/agents", label: "Agents", icon: Bot, count: undefined },
  ];

  async function signOut() {
    await api.logout().catch(() => undefined);
    window.location.assign("/login");
  }

  return (
    <Sidebar variant="inset">
      <SidebarHeader className="px-4 pt-5 pb-4">
        <Link href="/" className="flex items-center gap-2.5">
          <SekiMark className="h-[18px] w-auto text-foreground" />
          <span className="text-[15px] font-medium tracking-tight">seki</span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {nav.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active}>
                      <Link href={item.href}>
                        <item.icon />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                    {item.count !== undefined && item.count > 0 && (
                      <SidebarMenuBadge className="bg-held text-held-foreground rounded-full px-1.5 tabular-nums">
                        {item.count}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="gap-3 px-4 pb-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span
            className={`size-1.5 rounded-full ${connected ? "bg-foreground" : "bg-muted-foreground/40"}`}
            aria-hidden="true"
          />
          {connected ? "Live" : "Reconnecting…"}
        </div>
        <div className="flex items-center justify-between">
          <span className="truncate text-[13px]">{operator}</span>
          <button
            type="button"
            onClick={() => void signOut()}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
            aria-label="Sign out"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
