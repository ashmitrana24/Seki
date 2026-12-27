# ADR 0023: Security review before the first release

- Status: accepted
- Date: 2026-12-27

## Context

ADR 0018 reviewed the gateway before the dashboard, the waitlist and remote upstreams existed. This review covers what was added since: the admin API and dashboard (ADR 0019, 0020), the site's signup endpoint (ADR 0021) and HTTP upstreams (ADR 0022).

## Decision

Fixed:

- **The dashboard could be framed.** `SameSite=Strict` does not help when the framing page is on the same site, such as another port on localhost. A framed "Approve once" button could be clicked by accident. The dashboard now sends `frame-ancestors 'none'`, with the usual companion headers.
- **An agent could disguise a held call.** Bidi controls and zero-width characters in the arguments were shown raw, so an address could read as a different one to the approver. The dashboard and the CLI now print them as `\u` escapes. The hidden-character flag on tool definitions also missed the bidi isolates; it now covers every Unicode format character.
- **A remote server could keep the gateway listing tools forever** by always returning a cursor. Any agent's `tools/list` triggers that read. It now stops at 100 pages and treats the upstream as down.
- **The HTTPS guide exposed `/metrics`.** It now tells the reader to set `SEKI_METRICS_TOKEN`.

Accepted, and documented as known gaps or here:

- **Upstream answers have no size limit.** The MCP SDK buffers them, and a limit on the stream would also cut long-lived event streams.
- **Look-alike letters are not marked.** Marking them would flag ordinary non-English text.
- **The signup limit counts single addresses.** Someone with a large IPv6 range can add junk rows. The table holds nothing but emails, and they are confirmed before anyone is mailed.

## Alternatives considered

- **Reject hidden characters in arguments**: zero-width joiners are normal in emoji and in several scripts, so legitimate calls would fail.
- **A full content security policy for the dashboard**: it needs a nonce per request with Next.js. Nothing in the dashboard renders HTML from data, so framing was the practical risk.

## Consequences

- Emoji built from several characters show an escape between their parts in held calls.
- The review was done by the author, not by an independent party.

## Interview answer (30 seconds)

A human approval is only worth something if the human sees the real call. The review before launch found two ways around that: framing the dashboard so a click lands on "Approve", and bidi characters that make an address read as another. Both are fixed at the point where the call is shown, and the call itself is still forwarded byte for byte.
