# ADR 0008: Canonical JSON for every hash

- Status: accepted
- Date: 2026-12-21

## Context

Three security features compare hashes of JSON values:

- tool pinning (FR7): hash of `{name, description, inputSchema}`
- approvals bound to exact arguments (FR6): hash of `{session, tool, args}`
- the audit hash chain (FR9): hash of each record plus the previous hash

`JSON.stringify` depends on key insertion order, so equal values can produce different bytes. Different bytes mean false mismatches, or worse, two different values made to look alike.

## Decision

`packages/shared` provides `canonicalJson()` (a strict subset of RFC 8785/JCS): sorted keys, no whitespace, ES number formatting, `undefined` properties omitted. It **throws** on anything that isn't plain JSON (NaN/Infinity, bigint, Date/Map, cycles, `undefined` in arrays). `hashCanonical()` = SHA-256 of that string.

## Consequences

- Hashes are stable across processes, restarts and the wire. A property test checks that serialise, parse, serialise is a fixed point.
- Rejecting non-JSON values means a malformed input fails closed instead of hashing ambiguously.

## Interview answer (30 seconds)

"If I bind an approval to a hash of the arguments, I need the same arguments to always hash the same, and different arguments never to. Plain JSON.stringify depends on key order, so I wrote a canonical serialiser. Weird inputs fail loudly, and a property test with random JSON proves round-trip stability."
