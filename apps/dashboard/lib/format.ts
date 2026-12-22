import type { AuditEvent } from "./api";

/** "just now", "4m ago", "3h ago", then a date. */
export function ago(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function shortHash(hash: string): string {
  return hash.slice(0, 12);
}

/** How an event reads in the feed. `held` marks the one state that gets Shu. */
export type Tone = "allowed" | "blocked" | "held" | "neutral";

export interface Described {
  tone: Tone;
  title: string;
  detail: string;
}

const ADMIN: Partial<Record<string, string>> = {
  "agent.create": "Agent created",
  "agent.revoke": "Agent revoked",
  "agent.token": "Agent token issued",
  "agent.token_revoke": "Agent token revoked",
  "operator.create": "Operator created",
  "operator.revoke": "Operator revoked",
  "operator.login": "Operator signed in",
  "operator.logout": "Operator signed out",
  "session.revoke": "Session revoked",
  "tool.approve": "Tool definition approved",
  "tool.reject": "Tool definition rejected",
  "tool.revoke": "Tool approval withdrawn",
};

export function describe({ event: e }: AuditEvent): Described {
  const who = [e.agentId, e.tool].filter(Boolean).join(" · ");
  switch (e.kind) {
    case "decision": {
      const dry = e.mode === "dry_run" ? " (dry run)" : "";
      if (e.effect === "require_approval") {
        return {
          tone: "held",
          title: `Held at the checkpoint${dry}`,
          detail: `${who} · ${e.ruleId ?? ""}`,
        };
      }
      if (e.effect === "deny") {
        return {
          tone: "blocked",
          title: `Blocked${dry}`,
          detail: `${who} · ${e.code ?? e.ruleId ?? ""}`,
        };
      }
      const redacted = e.effect === "allow_with_redaction" ? " with redaction" : "";
      return {
        tone: "allowed",
        title: `Allowed${redacted}${dry}`,
        detail: `${who} · ${e.ruleId ?? ""}`,
      };
    }
    case "result":
      return { tone: "neutral", title: `Result: ${e.outcome ?? "?"}`, detail: who };
    case "approval":
      return {
        tone: e.action === "approved" ? "allowed" : "blocked",
        title:
          e.action === "approved" ? `Approved by ${e.actor ?? "?"}` : `Denied by ${e.actor ?? "?"}`,
        detail: `${who}${e.note ? ` · “${e.note}”` : ""}`,
      };
    case "admin":
      return {
        tone: "neutral",
        title: ADMIN[e.action ?? ""] ?? e.action ?? "Admin action",
        detail: [e.actor && `by ${e.actor}`, e.agentId ?? e.operatorId ?? e.tool ?? e.sessionId]
          .filter(Boolean)
          .join(" · "),
      };
  }
}
