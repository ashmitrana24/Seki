# ADR 0011: Tool registry: capability labels and definition pinning

- Status: accepted
- Date: 2026-12-21

## Context

FR3: tools carry capability labels, and unlabelled tools are treated as high risk. FR7: if an upstream tool's name, description or schema changes after approval, block it until it is re-approved (the rug-pull defence). The threat model also lists tool-description poisoning.

## Decision

**Labels live in the gateway config** (`tools: { email__send_email: { labels: [sends_external] } }`), next to the upstream definitions. Policies (Phase 3) refer to labels, not tool names, so one trifecta rule covers every tool with the same capability. A tool missing from the config gets all five labels.

**Pinning:**

- The pinned definition is `{upstream, name, title, description, inputSchema, outputSchema, annotations}`, hashed with canonical JSON (ADR 0008). Everything the model reads is pinned.
- `tool_definitions` stores every distinct definition ever seen, keyed `(tool_name, definition_hash)`, with status `pending | approved | rejected`.
- **A tool is visible in `tools/list` and callable only while its current definition is approved.** A changed definition is a new row in `pending`, so it is hidden and blocked until someone approves that exact hash.
- Upstream definitions are re-read on every agent `tools/list`, so a change is caught before the agent sees the new text.
- **Trust-on-first-use** (a dev flag) auto-approves only tool names never seen before. It can never approve a changed definition of a known tool.
- Decisions apply only to `pending` rows and require the exact hash (a prefix in the CLI, rejected if ambiguous), so a reviewer cannot approve text they have not seen. A DB constraint keeps status and decision metadata consistent.
- Blocked calls return `isError: true` with `_meta["seki/decision"] = {decision, code, callId}`. Unknown tools still get the SDK's standard `InvalidParams`.

**Poisoning heuristics** (`injection_phrase`, `secrecy_phrase`, `pseudo_tag`, `cross_tool_reference`, `hidden_unicode`, `very_long_description`) scan the description and the input schema. They **only annotate** pending definitions for the reviewer and never decide anything: a pending tool is already blocked.

## Alternatives considered

- **Labels in the policy file**: policies would then also define what tools _are_. Keeping capabilities with the tool inventory separates "what can this tool do" from "what may this agent do".
- **Pin by name only, or by description only**: misses schema changes, such as a new `bcc` parameter, and annotation changes.
- **Heuristics that auto-block**: high false-positive risk, and easy to evade anyway. Human review of every change is the actual control.

## Consequences

- With trust-on-first-use off, every new tool needs one `seki tools approve` before agents can use it. That friction is intended in production.
- Known limitation: the pin covers the _advertised_ definition. A malicious upstream can still change its behaviour without changing its description; argument policy, egress rules and the trifecta guard (Phase 3–4) cover that.

## Interview answer (30 seconds)

"I pin the hash of everything the model reads about a tool: description, schemas, annotations. Any change creates a new pending definition that's hidden and blocked until a human approves that exact hash. Trust-on-first-use exists for dev, but it can never approve a change to a known tool, so a rug pull always needs review. Injection heuristics only highlight things for the reviewer; they're not the control."
