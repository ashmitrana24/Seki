"use client";

import { useRef, useState, type SubmitEvent } from "react";
import { joinWaitlist } from "@/lib/api";

export function SignupForm({ id, button }: { id: string; button: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const field = input.current;
    if (!field) return;
    const email = field.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { setMessage("That email looks incomplete."); return; }
    setBusy(true);
    const result = await joinWaitlist(email);
    setBusy(false);
    setMessage(result.message);
    if (result.ok) field.value = "";
  }

  return (
    <>
      <form className="nl" noValidate onSubmit={(e) => {
          void submit(e);
        }}>
        <input
          ref={input}
          id={id}
          name="email"
          type="email"
          autoComplete="email"
          aria-label="Email"
          placeholder="you@email.com"
        />
        <button className="btn" disabled={busy}>
          {button}
        </button>
      </form>
      <p className="msg" role="status">
        {message}
      </p>
    </>
  );
}
