/**
 * The only file that talks to the backend.
 * Set NEXT_PUBLIC_API_URL in .env.local to switch it on. See BACKEND.md for the contract.
 */
const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "");

export interface Result {
  ok: boolean;
  message: string;
}

export async function joinWaitlist(email: string): Promise<Result> {
  if (!API_URL) return { ok: false, message: "Signups aren't connected yet, so nothing was sent." };
  try {
    const res = await fetch(`${API_URL}/waitlist`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) throw new Error(`Waitlist answered ${res.status}`);
    return { ok: true, message: "You're on the list." };
  } catch (error) {
    // eslint-disable-next-line no-console -- the visitor's only trace of a failed signup
    console.error(error);
    return { ok: false, message: "That didn't go through. Please try again in a moment." };
  }
}
