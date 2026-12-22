"use client";

import { Bot, Power } from "lucide-react";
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
import { api, useResource } from "@/lib/api";
import { useThrottledVersion } from "@/lib/events";
import { ago } from "@/lib/format";

export default function AgentsPage() {
  const version = useThrottledVersion(1000);
  const { data, error, refresh } = useResource(() => api.agents(), [version]);

  return (
    <>
      <PageHeader
        title="Agents"
        description={
          <>
            Identities that call tools through Seki. Create them with{" "}
            <code className="font-mono text-[12.5px]">seki agents create</code>.
          </>
        }
      />
      {error ? (
        <p className="text-muted-foreground">Could not load agents: {error.message}</p>
      ) : data === undefined ? (
        <Skeleton className="h-40 w-full" />
      ) : data.agents.length === 0 ? (
        <EmptyNote
          icon={Bot}
          title="No agents yet"
          description="Create one from the CLI, then point it at the gateway."
        />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Agent</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>State</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.agents.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-mono text-[12.5px]">{a.id}</TableCell>
                  <TableCell>{a.displayName}</TableCell>
                  <TableCell className="text-muted-foreground">{ago(a.createdAt)}</TableCell>
                  <TableCell>
                    {a.revokedAt === null ? (
                      <Badge variant="outline" className="font-normal">
                        Active
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground line-through">
                        Revoked {ago(a.revokedAt)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {a.revokedAt === null && (
                      <ConfirmAction
                        trigger={
                          <Button variant="ghost" size="sm">
                            <Power />
                            Revoke
                          </Button>
                        }
                        title={`Revoke ${a.id}?`}
                        description="Every token of this agent stops working on its next request, and its open approval requests expire. This cannot be undone."
                        confirmLabel="Revoke agent"
                        success={`Revoked ${a.id}.`}
                        onConfirm={async () => {
                          await api.revokeAgent(a.id);
                          refresh();
                        }}
                      />
                    )}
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
