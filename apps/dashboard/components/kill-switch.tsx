"use client";

import { useState } from "react";
import { Power } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, useResource } from "@/lib/api";

/** Revoke an agent outright: every token stops working and its open approvals expire. */
export function KillSwitch() {
  const agents = useResource(() => api.agents());
  const [agentId, setAgentId] = useState<string>("");
  const active = agents.data?.agents.filter((a) => a.revokedAt === null) ?? [];

  return (
    <div className="space-y-3">
      <Select value={agentId} onValueChange={setAgentId}>
        <SelectTrigger className="w-full" aria-label="Agent">
          <SelectValue placeholder={active.length === 0 ? "No active agents" : "Choose an agent"} />
        </SelectTrigger>
        <SelectContent>
          {active.map((a) => (
            <SelectItem key={a.id} value={a.id} className="font-mono text-[13px]">
              {a.id}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <ConfirmAction
        trigger={
          <Button variant="destructive" className="w-full" disabled={agentId === ""}>
            <Power />
            Revoke agent
          </Button>
        }
        title={`Revoke ${agentId}?`}
        description="Every token of this agent stops working on its next request, and its open approval requests expire. This cannot be undone; the agent needs a new identity to come back."
        confirmLabel="Revoke agent"
        success={`Revoked ${agentId}.`}
        onConfirm={async () => {
          await api.revokeAgent(agentId);
          setAgentId("");
          agents.refresh();
        }}
      />
    </div>
  );
}
