import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/** Machine-readable reasons the firewall stops a call. Policy rule ids join these in Phase 3. */
export type DenialCode = "tool_not_approved" | "tool_rejected" | "gateway_error";

export const DENIAL_META_KEY = "aaf/decision";

/**
 * A blocked call is returned as a tool result with `isError: true`, not a protocol error.
 * The agent's model reads it like any tool failure, so it can tell the user what happened
 * instead of the client crashing. The structured `_meta` entry carries the code and callId
 * for tools and tests; the text is for humans and models.
 */
export function denied(code: DenialCode, reason: string, callId: string): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: `Blocked by Agent Action Firewall: ${reason} (code: ${code}, callId: ${callId})`,
      },
    ],
    _meta: { [DENIAL_META_KEY]: { decision: "deny", code, callId } },
  };
}
