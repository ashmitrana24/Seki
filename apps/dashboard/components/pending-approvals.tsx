"use client";

import Link from "next/link";
import { ChevronRight, ShieldCheck } from "lucide-react";
import { EmptyNote } from "@/components/empty-note";
import { Skeleton } from "@/components/ui/skeleton";
import { api, useResource } from "@/lib/api";
import { useThrottledVersion } from "@/lib/events";
import { ago } from "@/lib/format";

/** Calls held for a human, oldest first: the one place Shu appears in a list. */
export function PendingApprovals({ limit }: { limit?: number }) {
  const version = useThrottledVersion(500);
  const { data, error } = useResource(() => api.approvals("pending"), [version]);

  if (error)
    return <p className="text-muted-foreground">Could not load approvals: {error.message}</p>;
  if (data === undefined) return <Skeleton className="h-24 w-full" />;
  const rows = [...data.approvals].reverse().slice(0, limit);
  if (rows.length === 0) {
    return (
      <EmptyNote
        icon={ShieldCheck}
        title="Nothing is waiting for you"
        description="When a policy holds a call for a human, it lands here."
      />
    );
  }
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((a) => (
        <li key={a.id}>
          <Link
            href={`/approvals/${a.id}`}
            className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/50"
          >
            <span className="size-2 shrink-0 rounded-full bg-held" aria-label="Held" />
            <div className="min-w-0 flex-1">
              <div className="truncate font-mono text-[13px]">{a.tool}</div>
              <div className="truncate text-xs text-muted-foreground">
                {a.agentId} · {a.reason}
              </div>
            </div>
            <time
              dateTime={a.createdAt}
              className="shrink-0 text-xs text-muted-foreground tabular-nums"
            >
              {ago(a.createdAt)}
            </time>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
