"use client";

import { useEffect } from "react";
import { Activity, Ban } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { EmptyNote } from "@/components/empty-note";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, useResource, type LiveSession } from "@/lib/api";
import { useThrottledVersion } from "@/lib/events";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The trifecta: private data plus untrusted content plus a way out (ADR 0013). */
function Trifecta({ s }: { s: LiveSession }) {
  const legs = [
    { on: s.privateDataSeen, label: "private data" },
    { on: s.untrustedContentSeen, label: "untrusted content" },
  ];
  return (
    <div className="flex flex-wrap gap-1">
      {legs.map((l) => (
        <span
          key={l.label}
          className={cn(
            "rounded-full border px-2 py-0.5 text-[11.5px]",
            l.on
              ? "border-foreground/70 text-foreground"
              : "border-dashed text-muted-foreground/70",
          )}
        >
          {l.label}
        </span>
      ))}
    </div>
  );
}

export default function SessionsPage() {
  const version = useThrottledVersion(1000);
  // Sessions live in the gateway's memory and opening one writes no audit event, so poll too.
  const { data, error, refresh } = useResource(() => api.sessions(), [version]);
  useEffect(() => {
    const timer = setInterval(refresh, 5000);
    return () => {
      clearInterval(timer);
    };
  }, [refresh]);

  return (
    <>
      <PageHeader
        title="Sessions"
        description="Open agent sessions and what each has done. Private data and untrusted content together arm the trifecta guard."
      />
      {error ? (
        <p className="text-muted-foreground">Could not load sessions: {error.message}</p>
      ) : data === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : data.sessions.length === 0 ? (
        <EmptyNote
          icon={Activity}
          title="No open sessions"
          description="Sessions appear when an agent connects."
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agent</TableHead>
                <TableHead>Seen</TableHead>
                <TableHead>Labels used</TableHead>
                <TableHead className="text-right">Calls</TableHead>
                <TableHead className="text-right">Last min</TableHead>
                <TableHead className="text-right">Spend</TableHead>
                <TableHead>Last active</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.sessions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <div className="font-medium">{s.agentId}</div>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {s.id.slice(0, 8)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Trifecta s={s} />
                  </TableCell>
                  <TableCell>
                    <div className="flex max-w-64 flex-wrap gap-1">
                      {s.usedLabels.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        s.usedLabels.map((l) => (
                          <Badge
                            key={l}
                            variant="secondary"
                            className="font-mono text-[11px] font-normal"
                          >
                            {l}
                          </Badge>
                        ))
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{s.callCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.callsLastMinute}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.spend}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {s.inFlight > 0 ? "now" : ago(s.lastSeen)}
                  </TableCell>
                  <TableCell className="text-right">
                    <ConfirmAction
                      trigger={
                        <Button variant="ghost" size="sm">
                          <Ban />
                          Revoke
                        </Button>
                      }
                      title="Revoke this session?"
                      description={`The gateway cuts ${s.agentId}'s session off on its next request and expires its open approvals. The agent can open a new session; to stop the agent itself, revoke the agent.`}
                      confirmLabel="Revoke session"
                      success="Session revoked."
                      onConfirm={async () => {
                        await api.revokeSession(s.id);
                        refresh();
                      }}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
