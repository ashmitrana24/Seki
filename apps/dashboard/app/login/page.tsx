"use client";

import { useState, type SyntheticEvent } from "react";
import { useRouter } from "next/navigation";
import { SekiMark } from "@/components/seki-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, ApiError } from "@/lib/api";
import { nextPath } from "@/lib/next-path";

export default function LoginPage() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  async function submit(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await api.login(token.trim());
      router.replace(nextPath(window.location.search));
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 401
          ? "That token is not valid, or it has been revoked."
          : "Could not reach the gateway. Is the admin API running?",
      );
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <SekiMark className="mb-10 h-7 w-auto text-foreground" />
        <h1 className="text-xl font-semibold tracking-tight">Sign in to Seki</h1>
        <p className="mt-1.5 text-muted-foreground">
          Paste the operator token from{" "}
          <code className="font-mono text-[12.5px]">seki operators create</code>.
        </p>
        <form onSubmit={(e) => void submit(e)} className="mt-8 space-y-3">
          <Label htmlFor="token" className="sr-only">
            Operator token
          </Label>
          <Input
            id="token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="seki_op_…"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
            }}
            className="h-10 font-mono text-[13px]"
            autoFocus
          />
          {error && (
            <p role="alert" className="text-[13px] text-muted-foreground">
              {error}
            </p>
          )}
          <Button type="submit" className="h-10 w-full" disabled={busy || token.trim() === ""}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
        <p className="mt-10 text-xs text-muted-foreground">
          The token is exchanged for a 12-hour session. It is never stored in the browser.
        </p>
      </div>
    </main>
  );
}
