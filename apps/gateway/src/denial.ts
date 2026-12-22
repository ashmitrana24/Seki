import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Machine-readable reasons the firewall stops a call. */
export type DenialCode =
  | "tool_not_approved"
  | "tool_rejected"
  | "invalid_arguments"
  | "policy_deny"
  | "approval_pending"
  | "approval_denied"
  | "approval_expired"
  | "approval_consumed"
  | "approval_unavailable"
  | "approval_limit"
  | "agent_revoked"
  | "audit_unavailable";

export const DENIAL_META_KEY = "seki/decision";

/**
 * A blocked call is returned as a tool result with `isError: true`, not a protocol error.
 * The agent's model reads it like any tool failure, so it can tell the user what happened
 * instead of the client crashing. The structured `_meta` entry carries the code and callId
 * for tools and tests; the text is for humans and models.
 */
export function denied(
  code: DenialCode,
  reason: string,
  callId: string,
  details?: { ruleId?: string; policyVersion?: string; approvalId?: string },
): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: `Blocked by Seki: ${reason} (code: ${code}, callId: ${callId})`,
      },
    ],
    _meta: { [DENIAL_META_KEY]: { decision: "deny", code, callId, ...details } },
  };
}
