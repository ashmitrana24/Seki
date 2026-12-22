"use client";

import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app-sidebar";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { api, useResource } from "@/lib/api";
import { FeedProvider } from "@/lib/events";

/** Every console page needs a session; without one, the API client sends you to /login. */
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const me = useResource(() => api.me());
  if (me.data === undefined) {
    return <div className="min-h-svh" aria-busy="true" />;
  }
  return (
    <FeedProvider>
      <SidebarProvider>
        <AppSidebar operator={me.data.operator} />
        <SidebarInset>
          <div className="flex h-12 items-center px-4 md:hidden">
            <SidebarTrigger />
          </div>
          <div className="mx-auto w-full max-w-6xl px-5 py-8 md:px-10 md:py-10">{children}</div>
        </SidebarInset>
      </SidebarProvider>
    </FeedProvider>
  );
}
