# ADR 0012: Policy semantics and argument validation

- Status: accepted
- Date: 2026-12-21

## Context

ADR 0002 chose a custom YAML policy language with a pure evaluator. This ADR fixes the semantics, because subtle choices here decide whether odd input can widen what is allowed. FR2 asks for rules on agent, tool, argument values (allowlists, regex, numeric limits, path prefixes, recipient domains) and session state, validation at load time, and a dry-run mode. FR5 asks for schema validation that rejects extra fields.

## Decision

**Evaluation:**

- Every rule that matches is collected. The winner is the most severe effect (`deny > require_approval > allow_with_redaction > allow`), with ties going to the smallest id. Nothing matching means `default-deny`.
- File order never matters. A property test shuffles the rules and checks the decision is unchanged.
- A decision carries the winning rule, every matched rule, the reason, and `policyVersion` (a content hash of the policy).

**Condition semantics** (the part an interviewer will probe):

- A positive operator (`domain_in`, `path_prefix`, `in`, `regex`, numeric comparisons) **needs proof**. A missing value, a wrong type or an empty array fails it. For an array value, every element must pass.
- Each `not_*` operator is the exact negation of its positive form. So a deny rule with `not_domain_in` fires when _any_ recipient is outside the list, and also when `to` is missing.
- The result: a malformed argument can make an allow rule _not_ match, or a deny rule match, but never the other way round.
- Paths are resolved through own properties only, and `__proto__`, `prototype` and `constructor` are rejected at load.
- `path_prefix` normalises first (`/home/alice/../../etc/passwd` becomes `/etc/passwd`), matches only at a `/` boundary (`/home/alice2` is not under `/home/alice`), and counts relative paths only when the rule declares `relative_to`.
- `domain_in` parses one address (`Bob <bob@acme.test>` works). Anything that isn't exactly one address fails, including `a@acme.test, x@evil.test` and `a@acme.test@evil.test`. `*.acme.test` matches subdomains only, not the bare domain.
- Regexes are full-match, so an unanchored allowlist can't be bypassed with a prefix or suffix.
- Regexes run on JS's backtracking engine, so patterns with nested quantifiers or backreferences, or over 256 characters, are rejected at load, and values over 10,000 characters never match.

**Loading:** zod validation plus compile-time checks. Errors list every issue with its path in one pass.

**Not supported yet:**

- `allow_with_redaction` is rejected at load until redaction ships (Phase 7). Accepting it would silently allow without redacting.
- `require_approval` currently denies, with code `approval_required`, until the approval service exists (Phase 5). That is fail closed.

**Dry run:** `mode: dry_run` evaluates every call, logs `would_deny` / `would_require_approval`, and forwards. Argument validation is still enforced, because dry run is for trialling rules, not for letting malformed input through.

**Argument validation (FR5)** runs before policy, so policy conditions see schema-valid data:

- ajv runs against the tool's own `inputSchema`. The engine (draft-07 or 2020-12) is chosen from `$schema`.
- `additionalProperties: false` is added to every object node that has `properties` and doesn't specify it. Nodes under `allOf` are left alone, because closing each branch of an intersection would reject valid input.
- No coercion and no defaults: the arguments that were validated are exactly the ones forwarded.
- Validators are cached per definition hash. A schema that cannot be compiled denies every call.
- Errors name fields, never values.

## Alternatives considered

- **First-match-wins (firewall-style ordered rules)**: familiar, but a reordered file silently changes behaviour, and reviewers have to read top to bottom.
- **RE2 for regexes**: linear-time, but a native add-on with an install script. Load-time pattern checks plus an input cap cover the realistic risk, since patterns are written by the operator.

## Consequences

- An authoring mistake such as a forgotten `relative_to` errs toward denying (a false positive), never toward allowing. The Phase 8 false-positive rate measures the cost.
- Session conditions (`session.*`) are evaluated against an empty session until Phase 4 fills it in.

## Interview answer (30 seconds)

"Decisions are order-independent: the strictest matching rule wins, and nothing matching means deny. I proved it with a shuffle property test. The subtle part is conditions: positive operators need proof, and the negative ones are exact negations. So a missing field, a wrong type or a list with one bad recipient can only make things stricter. Paths are normalised before prefix checks, regexes are full-match with load-time ReDoS checks, and schema validation rejects extra fields without ever coercing what gets forwarded."
