# ADR 0006: Groq for the demo agent, a scripted agent for tests

- Status: accepted
- Date: 2026-12-21

## Context

The demo needs a real LLM agent that gets prompt-injected. Test and red-team results must be reproducible and must not need an API key in CI.

## Decision

- **Demo agent:** an OpenAI-compatible chat-completions client pointed at Groq (free tier, tool-capable Llama models). Provider, base URL and model come from environment variables, so moving to a paid provider is a config change.
- **Tests and red-team:** a deterministic **scripted agent** that replays fixed sequences of tool calls, as an injected agent would make them.
- LLM-driven red-team runs are reported separately, with N trials per scenario, and labelled non-deterministic.

## Alternatives considered

- **Anthropic / OpenAI directly**: better tool use, but paid from day one. Possible later through the same interface.
- **Local Ollama**: free, but tool calling is less reliable, it needs a large Docker image, and disk space on the dev machine is limited.

## Consequences

- CI never calls an LLM, and results are reproducible.
- The firewall doesn't care which model drives the agent, which is the point: it enforces policy on actions, whatever the model.

## Interview answer (30 seconds)

"The firewall's claim is model-independent, so I proved it with a deterministic scripted agent in CI. Then I showed the same attack with a real LLM. The real-LLM numbers are reported separately because they're non-deterministic."
