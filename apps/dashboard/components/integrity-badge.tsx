"use client";

import { ShieldCheck, ShieldX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, useResource } from "@/lib/api";
import { useThrottledVersion } from "@/lib/events";
import { shortHash } from "@/lib/format";

/** Re-verifies the audit hash chain (ADR 0015) after new events, at most every 10 s. */
export function IntegrityBadge() {
  const version = useThrottledVersion(10_000);
  const { data, error } = useResource(() => api.verifyAudit(), [version]);

  if (error) {
    return <Badge variant="outline">Audit check unavailable</Badge>;
  }
  if (data === undefined) {
    return <Badge variant="outline">Checking audit chain…</Badge>;
  }
  const chain = data.chain;
  if (!chain.ok) {
    return (
      <Badge className="gap-1.5">
        <ShieldX className="size-3.5" />
        Audit chain broken at seq {chain.seq}
      </Badge>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className="gap-1.5 font-normal">
          <ShieldCheck className="size-3.5" />
          Audit chain intact · {chain.count.toLocaleString()} events
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        <span className="font-mono">head {shortHash(chain.head)}</span>
      </TooltipContent>
    </Tooltip>
  );
}
