"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Radio, Settings2, X } from "lucide-react";
import { EmptyNote } from "@/components/empty-note";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
} from "@/components/ui/item";
import { useFeed } from "@/lib/events";
import { ago, describe, type Tone } from "@/lib/format";
import { cn } from "@/lib/utils";

const ICONS: Record<Tone, typeof Check> = {
  allowed: Check,
  blocked: X,
  held: Radio,
  neutral: Settings2,
};

/**
 * The live decision feed: every audit event as it commits, newest first. Structure from
 * the 21st.dev "Activity Feed" (https://21st.dev/@felipemenezes098/components/item-19) on
 * shadcn's Item. Results are left out: the decision already says what happened.
 */
export function DecisionFeed({ limit = 40 }: { limit?: number }) {
  const { events } = useFeed();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 15_000);
    return () => {
      clearInterval(timer);
    };
  }, []);

  const shown = events.filter((e) => e.event.kind !== "result").slice(0, limit);
  if (shown.length === 0) {
    return (
      <EmptyNote
        icon={Radio}
        title="Quiet at the checkpoint"
        description="Decisions appear here the moment an agent calls a tool."
      />
    );
  }

  return (
    <ItemGroup>
      {shown.map((e, i) => {
        const d = describe(e);
        const Icon = ICONS[d.tone];
        const row = (
          <Item
            size="sm"
            className="animate-in fade-in slide-in-from-top-1 duration-300 ease-(--ease-seki)"
          >
            <ItemMedia
              variant="icon"
              className={cn(
                "size-7 rounded-md",
                d.tone === "held" && "border-held/30 bg-held/10 text-held",
                d.tone === "blocked" && "text-foreground",
              )}
            >
              <Icon className="size-3.5" />
            </ItemMedia>
            <ItemContent className="min-w-0 gap-0.5">
              <ItemTitle
                className={cn(
                  "text-[13.5px]",
                  e.event.kind === "decision" &&
                    d.tone === "blocked" &&
                    "line-through decoration-1",
                )}
              >
                {d.title}
              </ItemTitle>
              <ItemDescription className="truncate font-mono text-[12px]">
                {d.detail}
              </ItemDescription>
            </ItemContent>
            <ItemFooter className="basis-auto">
              <time dateTime={e.event.ts} className="text-xs text-muted-foreground tabular-nums">
                {ago(e.event.ts, now)}
              </time>
            </ItemFooter>
          </Item>
        );
        return (
          <div key={e.seq}>
            {d.tone === "held" ? (
              <Link
                href="/approvals"
                className="block rounded-md transition-colors hover:bg-accent/50"
              >
                {row}
              </Link>
            ) : (
              row
            )}
            {i < shown.length - 1 && <ItemSeparator />}
          </div>
        );
      })}
    </ItemGroup>
  );
}
