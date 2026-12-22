"use client";

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, X } from "lucide-react";
import { toast } from "sonner";
import { JsonBlock } from "@/components/json-block";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, useResource } from "@/lib/api";
import { useThrottledVersion } from "@/lib/events";
import { ago } from "@/lib/format";

export default function ApprovalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const version = useThrottledVersion(500);
  const { data, error, refresh } = useResource(() => api.approval(id), [id, version]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  if (error) return <p className="text-muted-foreground">{error.message}</p>;
  if (data === undefined) return <Skeleton className="h-64 w-full" />;
  const a = data.approval;
  const pending = a.status === "pending";

  async function decide(verb: "approve" | "deny") {
    setBusy(true);
    try {
      await api.decideApproval(id, verb, note.trim() || undefined);
      toast(verb === "approve" ? `Approved ${a.tool}. It runs once.` : `Denied ${a.tool}.`);
      refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "The decision failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Link
        href="/approvals"
        className="mb-6 inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        Approvals
      </Link>
      <PageHeader
        title={a.tool}
        description={
          <>
            {pending
              ? "Held at the checkpoint"
              : `Decided${a.decidedBy ? ` by ${a.decidedBy}` : ""}`}{" "}
            · {a.agentId} · asked {ago(a.createdAt)}
          </>
        }
        actions={
          pending ? (
            <Badge className="gap-1.5 bg-held text-held-foreground">Waiting for you</Badge>
          ) : (
            <Badge variant="outline" className="capitalize">
              {a.status}
            </Badge>
          )
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section>
            <h2 className="mb-2 text-[13px] font-medium text-muted-foreground">
              Arguments, exactly as the agent sent them
            </h2>
            <JsonBlock value={a.args} />
            <p className="mt-2 text-xs text-muted-foreground">
              Values that look like secrets are masked.
            </p>
          </section>
          <section>
            <h2 className="mb-2 text-[13px] font-medium text-muted-foreground">Session so far</h2>
            <JsonBlock value={a.sessionSummary} />
          </section>
        </div>

        <aside className="space-y-6">
          <dl className="space-y-3 text-[13px]">
            <div>
              <dt className="text-muted-foreground">Rule</dt>
              <dd className="font-mono">{a.ruleId}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Why</dt>
              <dd>{a.reason}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Session</dt>
              <dd className="font-mono text-[12px] break-all">{a.sessionId}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Policy</dt>
              <dd className="font-mono">{a.policyVersion}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{pending ? "Expires" : "Expired or used"}</dt>
              <dd>{new Date(a.expiresAt).toLocaleString()}</dd>
            </div>
            {a.decisionNote && (
              <div>
                <dt className="text-muted-foreground">Note</dt>
                <dd>{a.decisionNote}</dd>
              </div>
            )}
          </dl>

          {pending && (
            <div className="space-y-3 rounded-lg border p-4">
              <Label htmlFor="note">Note (optional)</Label>
              <Textarea
                id="note"
                value={note}
                maxLength={2000}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
                placeholder="Why, for the audit log"
                className="min-h-20"
              />
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" disabled={busy} onClick={() => void decide("deny")}>
                  <X />
                  Deny
                </Button>
                <Button disabled={busy} onClick={() => void decide("approve")}>
                  <Check />
                  Approve once
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Approving lets this exact call run once: when the held call resumes, or on the
                agent&apos;s next identical retry.
              </p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
