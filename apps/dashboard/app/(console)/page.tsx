"use client";

import Link from "next/link";
import { DecisionFeed } from "@/components/decision-feed";
import { IntegrityBadge } from "@/components/integrity-badge";
import { KillSwitch } from "@/components/kill-switch";
import { PageHeader } from "@/components/page-header";
import { PendingApprovals } from "@/components/pending-approvals";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function OverviewPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        description="Every tool call through the checkpoint, as it happens."
        actions={<IntegrityBadge />}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="min-w-0 gap-3 shadow-none">
          <CardHeader>
            <CardTitle className="text-[15px]">Live decisions</CardTitle>
            <CardDescription>Allowed, blocked and held calls, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            <DecisionFeed />
          </CardContent>
        </Card>
        {/* Held calls come first on small screens: they are the reason to open the console. */}
        <div className="order-first min-w-0 space-y-6 lg:order-none">
          <Card className="gap-3 shadow-none">
            <CardHeader>
              <CardTitle className="text-[15px]">Waiting for you</CardTitle>
              <CardDescription>
                Held calls.{" "}
                <Link href="/approvals" className="underline underline-offset-4">
                  See all
                </Link>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <PendingApprovals limit={5} />
            </CardContent>
          </Card>
          <Card className="gap-3 shadow-none">
            <CardHeader>
              <CardTitle className="text-[15px]">Kill switch</CardTitle>
              <CardDescription>Cut an agent off everywhere, at once.</CardDescription>
            </CardHeader>
            <CardContent>
              <KillSwitch />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
