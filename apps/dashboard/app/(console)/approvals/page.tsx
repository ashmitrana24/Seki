"use client";

import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { PendingApprovals } from "@/components/pending-approvals";
import { Badge } from "@/components/ui/badge";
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

export default function ApprovalsPage() {
  const version = useThrottledVersion(1000);
  const all = useResource(() => api.approvals(), [version]);
  const decided = all.data?.approvals.filter((a) => a.status !== "pending").slice(0, 50) ?? [];

  return (
    <>
      <PageHeader
        title="Approvals"
        description="Calls a policy held for a human. Each approval lets one exact call run once."
      />
      <section className="space-y-3">
        <h2 className="text-[13px] font-medium text-muted-foreground">Waiting</h2>
        <PendingApprovals />
      </section>
      <section className="mt-10 space-y-3">
        <h2 className="text-[13px] font-medium text-muted-foreground">Recently decided</h2>
        {decided.length === 0 ? (
          <p className="text-muted-foreground">No decisions yet.</p>
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tool</TableHead>
                  <TableHead>Agent</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead>By</TableHead>
                  <TableHead className="text-right">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {decided.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono text-[12.5px]">
                      <Link href={`/approvals/${a.id}`} className="hover:underline">
                        {a.tool}
                      </Link>
                    </TableCell>
                    <TableCell>{a.agentId}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-normal capitalize">
                        {a.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{a.decidedBy ?? "—"}</TableCell>
                    <TableCell className="text-right text-muted-foreground tabular-nums">
                      {ago(a.decidedAt ?? a.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </>
  );
}
