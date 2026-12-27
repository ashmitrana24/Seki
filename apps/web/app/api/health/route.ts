import { database } from "../../../lib/waitlistDb";

/** For the uptime check: 204 when a signup could be stored, 503 when not. */
export async function GET(): Promise<Response> {
  try {
    await database().query("SELECT 1 FROM waitlist LIMIT 1");
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    // eslint-disable-next-line no-console -- the host's log is where the reason belongs
    console.error("waitlist database check failed:", error);
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
