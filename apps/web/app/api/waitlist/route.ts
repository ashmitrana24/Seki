import { isIP } from "node:net";
import pg from "pg";

/** Enough for an office behind one address, too few to fill the table by hand. */
const POSTS_PER_WINDOW = 10;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_BODY_BYTES = 1024;
const MAX_EMAIL_LENGTH = 254;
/** The form's own check, minus control characters and a second "@". */
const EMAIL = /^[^\s@\p{C}]+@[^\s@\p{C}]+\.[^\s@\p{C}]+$/u;

/** Posts per address in the current window. Cleared with each window, so it stays small. */
const posts = new Map<string, number>();
let windowEndsAt = 0;

let pool: pg.Pool | undefined;

function database(): pg.Pool {
  if (pool) return pool;
  const connectionString = process.env.WAITLIST_DATABASE_URL;
  // Without this check pg would quietly try a default local database.
  if (!connectionString) throw new Error("WAITLIST_DATABASE_URL is not set");
  pool = new pg.Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
  });
  // An idle connection dropping must not crash the site; the next query reconnects.
  pool.on("error", () => undefined);
  return pool;
}

/**
 * The visitor's address: the last X-Forwarded-For entry, the one added by the nearest proxy.
 * Earlier entries are whatever the client sent. Next fills the header from the socket when
 * it is absent.
 */
function clientAddress(request: Request): string {
  const last = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
  return isIP(last) ? last : "unknown";
}

function overLimit(address: string): boolean {
  const now = Date.now();
  if (now >= windowEndsAt) {
    posts.clear();
    windowEndsAt = now + WINDOW_MS;
  }
  const count = (posts.get(address) ?? 0) + 1;
  posts.set(address, count);
  return count > POSTS_PER_WINDOW;
}

async function readEmail(request: Request): Promise<string | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null || !("email" in body)) return null;
  if (typeof body.email !== "string") return null;
  const email = body.email.trim().toLowerCase();
  return email.length <= MAX_EMAIL_LENGTH && EMAIL.test(email) ? email : null;
}

/**
 * Join the waitlist. A repeated email gets the same answer as a new one, so the endpoint never
 * reveals who is on the list. A database failure is left to throw: Next logs it and answers 500.
 */
export async function POST(request: Request): Promise<Response> {
  if (overLimit(clientAddress(request))) {
    const retryAfter = Math.ceil((windowEndsAt - Date.now()) / 1000);
    return new Response(null, { status: 429, headers: { "Retry-After": String(retryAfter) } });
  }
  // Browsers always declare the length, and the server holds the client to it.
  const declared = request.headers.get("content-length");
  if (declared === null) return new Response(null, { status: 411 });
  if (Number(declared) > MAX_BODY_BYTES) return new Response(null, { status: 413 });

  const email = await readEmail(request);
  if (email === null) return new Response(null, { status: 400 });

  await database().query("INSERT INTO waitlist (email) VALUES ($1) ON CONFLICT DO NOTHING", [
    email,
  ]);
  return new Response(null, { status: 204 });
}
