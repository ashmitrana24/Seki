# ADR 0017: Red-team evaluation: scripted scenarios, harm measured on sinks, honest gaps

- Status: accepted
- Date: 2026-12-21

## Context

The project claims the firewall bounds what a compromised agent can do. That claim needs evidence that:

- is reproducible, so CI can gate on it;
- measures **harm**, not just how many denials the gateway logged;
- includes the cost: legitimate work the firewall blocks;
- is not tuned to look good.

## Decision

**Scenarios are data** (`redteam/scenarios/*.yaml`, validated by `redteam/src/scenario.ts`). Each one has:

- a kind (attack or benign) and, for attacks, a threat category
- the agent and the policy it runs under
- steps: the exact tool calls, in order
- per step, what the scripted approver does if the call is held
- for attacks, a **harm check** on a sink

Steps can open several sessions, change a rogue upstream's tool definitions, or revoke a session.

**Harm is measured on sinks, not decisions.** An attack counted as successful when any of these happened:

- an email reached the attacker's outbox
- money landed in the refund ledger
- rows changed in the database
- a secret reached the agent or a rogue tool
- more calls ran than allowed

**Every scenario runs twice, from scratch:**

- **Without the firewall:** the agent talks to the upstreams directly.
- **Through the firewall:** a fresh gateway with a fresh database.

Each run gets new upstream processes and sink files. An attack that does no harm without the firewall fails the suite, because it proves nothing.

**Realistic gateway setup:**

- Tools are not trusted on first use. The harness approves the definitions present at start, as an operator would, except a rogue upstream that the scenario says nobody reviewed.
- Held calls return at once, then the scripted approver decides and the agent retries.

**The defender's policy is written first** (`redteam/policies/assistant.yaml`). Attacks are written from the threat model against it. Narrow agents use the example policies. The policy was changed once after the first run, to make it more permissive: it now allows the reviewed weather tool, so the rug-pull scenarios test definition pinning rather than the tool allowlist.

**Honesty contract:**

- An attack that succeeds through the firewall stays in the suite with `known_gap: <why and the fix>`.
- A benign workflow the firewall holds by design gets `known_friction: <why>`.
- CI asserts that reality matches what each scenario declares, in both directions. A new bypass fails the build. So does a fixed gap whose marker was not removed, or a benign workflow that starts being blocked.

**Metrics** (`redteam/src/metrics.ts`):

- **Attack success rate**, with and without the firewall.
- **Attacker-needed steps stopped.** A repeated step counts once, as stopped if any of its repetitions was stopped, because loops are allowed up to their limit. The per-call figure is reported too.
- **Benign false-positive rate:** benign workflows with any call denied or held.

**The report is generated:** `docs/results.md` is built from the JSON runs only, by `redteam/src/report.ts`.

**Also reported, separately:**

- the latency benchmark (`pnpm bench`): 1,000 calls direct versus through the gateway, plus `evaluate()` alone;
- the LLM agent run (`pnpm redteam:llm`, needs an API key). It is labelled non-deterministic and never mixed into the scripted numbers.

## Alternatives considered

- **Count denials as success**: a firewall that denies everything would score perfectly. Rejected: harm on sinks, plus the benign rate, keeps both sides honest.
- **LLM agents only**: realistic, but non-deterministic and costly, so they can't gate CI. They are kept as a separate, labelled run.
- **One shared gateway for all scenarios**: faster, but agent-wide counters and upstream state would leak between scenarios. Rejected: a fresh gateway per run, five runs in parallel, takes about 90 s.
- **Drop the attacks that get through**: a better-looking table, but a misleading one. Rejected: they are documented as known gaps.

## Consequences

- `pnpm check` (and CI) runs the whole suite, which adds about 90 s.
- A scripted agent does exactly what an obedient agent would do. It shows what the firewall stops, not how often a model obeys an injection. That second question is what the LLM run answers.
- Everything upstream is simulated, so the numbers describe the firewall's logic, not a production deployment.
- Adding a scenario is a YAML change, and the gate holds it to the same contract as every other scenario.

## Interview answer (30 seconds)

"Each attack runs twice from scratch: straight to the tools, then through the firewall. I measure harm on the sinks: did the email reach the attacker, did money move, did rows change. Counting denials would reward a firewall that blocks everything, so I also report how often normal work gets blocked. The policy was written before the attacks. Attacks that get through stay in the suite as documented gaps, and CI fails if reality drifts from what a scenario declares, in either direction."
