"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/*
 * The admin API (ADR 0020), reached through this app's /api rewrite so the session cookie
 * stays same-origin. Shapes mirror apps/gateway/src/admin.ts.
 */

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "consumed";
export type ToolStatus = "pending" | "approved" | "rejected";

export interface Approval {
  id: string;
  sessionId: string;
  agentId: string;
  tool: string;
  args: unknown;
  ruleId: string;
  reason: string;
  policyVersion: string;
  sessionSummary: unknown;
  status: ApprovalStatus;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
}

export interface LiveSession {
  id: string;
  agentId: string;
  lastSeen: string;
  inFlight: number;
  usedLabels: string[];
  privateDataSeen: boolean;
  untrustedContentSeen: boolean;
  callCount: number;
  spend: number;
  callsLastMinute: number;
}

export interface Agent {
  id: string;
  displayName: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface ToolDefinition {
  toolName: string;
  definitionHash: string;
  definition: unknown;
  status: ToolStatus;
  flags: string[];
  firstSeenAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
}

export type ChainCheck =
  | { ok: true; count: number; head: string }
  | { ok: false; count: number; seq: string; reason: string };

/** One audit record as the live feed delivers it. */
export interface AuditEvent {
  seq: string;
  hash: string;
  event: {
    kind: "decision" | "result" | "approval" | "admin";
    ts: string;
    action?: string;
    actor?: string;
    effect?: string;
    code?: string;
    ruleId?: string;
    outcome?: string;
    tool?: string;
    agentId?: string;
    sessionId?: string;
    approvalId?: string;
    operatorId?: string;
    note?: string;
    mode?: string;
  };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init.body === undefined ? init.headers : { "content-type": "application/json" },
    cache: "no-store",
  });
  if (res.status === 401 && typeof window !== "undefined" && path !== "/login") {
    const { pathname, search } = window.location;
    window.location.assign(`/login?${new URLSearchParams({ next: pathname + search }).toString()}`);
  }
  const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
  if (!res.ok) throw new ApiError(res.status, body.message ?? body.error ?? res.statusText);
  return body as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export const api = {
  login: (token: string) => post<{ operator: string }>("/login", { token }),
  logout: () => post<{ ok: true }>("/logout"),
  me: () => request<{ operator: string }>("/me"),
  approvals: (status?: ApprovalStatus) =>
    request<{ approvals: Approval[] }>(`/approvals${status ? `?status=${status}` : ""}`),
  approval: (id: string) => request<{ approval: Approval }>(`/approvals/${id}`),
  decideApproval: (id: string, verb: "approve" | "deny", note?: string) =>
    post<{ approval: Approval }>(`/approvals/${id}/${verb}`, note ? { note } : undefined),
  sessions: () => request<{ sessions: LiveSession[] }>("/sessions"),
  revokeSession: (id: string) => post<{ ok: true }>(`/sessions/${id}/revoke`),
  agents: () => request<{ agents: Agent[] }>("/agents"),
  revokeAgent: (id: string) => post<{ ok: true }>(`/agents/${id}/revoke`),
  tools: (filter: { status?: ToolStatus; name?: string } = {}) => {
    const q = new URLSearchParams(filter).toString();
    return request<{ tools: ToolDefinition[] }>(`/tools${q ? `?${q}` : ""}`);
  },
  decideTool: (name: string, verb: "approve" | "reject", hash: string) =>
    post<{ tool: ToolDefinition }>(`/tools/${encodeURIComponent(name)}/${verb}`, { hash }),
  revokeTool: (name: string) =>
    post<{ tools: ToolDefinition[] }>(`/tools/${encodeURIComponent(name)}/revoke`),
  verifyAudit: () => request<{ chain: ChainCheck }>("/audit/verify"),
};

/**
 * Load `fetcher`, and reload it whenever `deps` change (pass the live feed's version to
 * refresh on every new event) or `refresh()` is called. Keeps showing the last data while
 * a reload runs.
 */
export function useResource<T>(fetcher: () => Promise<T>, deps: readonly unknown[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<Error | undefined>(undefined);
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    let cancelled = false;
    fetcherRef.current().then(
      (value) => {
        if (cancelled) return;
        setData(value);
        setError(undefined);
      },
      (err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err : new Error(String(err)));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [tick, ...deps]);

  const refresh = useCallback(() => {
    setTick((t) => t + 1);
  }, []);
  return { data, error, loading: data === undefined && error === undefined, refresh };
}
