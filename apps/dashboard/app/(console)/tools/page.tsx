"use client";

import { useState } from "react";
import { AlertTriangle, Check, Undo2, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { printableJson } from "@seki/shared/printable";
import { ConfirmAction } from "@/components/confirm-action";
import { EmptyNote } from "@/components/empty-note";
import { JsonBlock } from "@/components/json-block";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api, useResource, type ToolDefinition } from "@/lib/api";
import { diffLines } from "@/lib/diff";
import { useThrottledVersion } from "@/lib/events";
import { ago, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";

function Diff({ before, after }: { before: unknown; after: unknown }) {
  const lines = diffLines(printableJson(before), printableJson(after));
  return (
    <pre className="overflow-x-auto rounded-lg border bg-muted/40 py-3 font-mono text-[12.5px] leading-relaxed">
      {lines.map((l, i) => (
        <div
          key={i}
          className={cn(
            "px-4",
            l.op === "add" && "bg-foreground/[0.07] font-medium",
            l.op === "del" && "text-muted-foreground line-through",
          )}
        >
          <span className="mr-3 inline-block w-2 text-muted-foreground select-none">
            {l.op === "add" ? "+" : l.op === "del" ? "−" : " "}
          </span>
          {l.text}
        </div>
      ))}
    </pre>
  );
}

function PendingDefinition({
  pending,
  approved,
  onDone,
}: {
  pending: ToolDefinition;
  approved: ToolDefinition | undefined;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function decide(verb: "approve" | "reject") {
    setBusy(true);
    try {
      await api.decideTool(pending.toolName, verb, pending.definitionHash);
      toast(
        `${verb === "approve" ? "Approved" : "Rejected"} ${pending.toolName}. The gateway applies it within seconds.`,
      );
      onDone();
    } catch (err) {
      toast(err instanceof Error ? err.message : "The decision failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="font-mono text-[14px] font-medium">{pending.toolName}</CardTitle>
        <CardDescription>
          {approved ? "Changed definition" : "New tool"} ·{" "}
          <span className="font-mono">{shortHash(pending.definitionHash)}</span> · first seen{" "}
          {ago(pending.firstSeenAt)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {pending.flags.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3">
            <AlertTriangle className="size-4" />
            <span className="text-[13px]">Flagged for possible injection:</span>
            {pending.flags.map((f) => (
              <Badge key={f} variant="outline" className="font-mono text-[11.5px] font-normal">
                {f}
              </Badge>
            ))}
          </div>
        )}
        {approved ? (
          <>
            <p className="text-[13px] text-muted-foreground">
              Against the approved definition{" "}
              <span className="font-mono">{shortHash(approved.definitionHash)}</span>:
            </p>
            <Diff before={approved.definition} after={pending.definition} />
          </>
        ) : (
          <JsonBlock value={pending.definition} />
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => void decide("reject")}>
            <X />
            Reject
          </Button>
          <Button disabled={busy} onClick={() => void decide("approve")}>
            <Check />
            Approve this definition
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function ToolsPage() {
  const version = useThrottledVersion(1000);
  const { data, error, refresh } = useResource(() => api.tools(), [version]);

  if (error) return <p className="text-muted-foreground">Could not load tools: {error.message}</p>;
  if (data === undefined) return <Skeleton className="h-64 w-full" />;

  const pending = data.tools.filter((t) => t.status === "pending");
  const approved = data.tools.filter((t) => t.status === "approved");
  const approvedOf = (name: string) => approved.find((t) => t.toolName === name);

  return (
    <>
      <PageHeader
        title="Tool review"
        description="A tool is hidden from agents until its exact definition is approved. Any change to a description or schema comes back here."
      />
      <section className="space-y-4">
        <h2 className="text-[13px] font-medium text-muted-foreground">Waiting for review</h2>
        {pending.length === 0 ? (
          <EmptyNote
            icon={Wrench}
            title="Every tool is reviewed"
            description="New or changed definitions land here."
          />
        ) : (
          pending.map((p) => (
            <PendingDefinition
              key={p.definitionHash}
              pending={p}
              approved={approvedOf(p.toolName)}
              onDone={refresh}
            />
          ))
        )}
      </section>
      <section className="mt-10 space-y-3">
        <h2 className="text-[13px] font-medium text-muted-foreground">Approved</h2>
        {approved.length === 0 ? (
          <p className="text-muted-foreground">No approved tools yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {approved.map((t) => (
              <li key={t.definitionHash} className="flex items-center gap-3 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{t.toolName}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {shortHash(t.definitionHash)}
                </span>
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  {t.decidedBy ? `by ${t.decidedBy}` : ""}
                </span>
                <ConfirmAction
                  trigger={
                    <Button variant="ghost" size="sm">
                      <Undo2 />
                      Revoke
                    </Button>
                  }
                  title={`Withdraw approval from ${t.toolName}?`}
                  description="Calls to this tool are denied within seconds, until its definition is reviewed again."
                  confirmLabel="Revoke tool"
                  success={`Revoked ${t.toolName}.`}
                  onConfirm={async () => {
                    await api.revokeTool(t.toolName);
                    refresh();
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
