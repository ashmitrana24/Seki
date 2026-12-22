// The live audit feed (ADR 0020). Every other /api path goes through the rewrite in
// next.config.ts, but Next's rewrite proxy buffers streamed responses, so this one route
// pipes the admin API's event stream itself. Route handlers take precedence over rewrites.

export const dynamic = "force-dynamic";

const adminUrl = process.env["ADMIN_URL"] ?? "http://127.0.0.1:8788";

export async function GET(request: Request): Promise<Response> {
  const headers: Record<string, string> = { accept: "text/event-stream" };
  // Only what the admin API needs: the session cookie and the resume point.
  for (const name of ["cookie", "last-event-id"]) {
    const value = request.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  let upstream: Response;
  try {
    upstream = await fetch(`${adminUrl}/admin/events`, {
      headers,
      signal: request.signal,
      cache: "no-store",
    });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
  if (!upstream.ok || upstream.body === null) {
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
    });
  }
  return new Response(upstream.body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
