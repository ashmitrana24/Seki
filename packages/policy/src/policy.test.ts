import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { compilePolicy, loadPolicy, PolicyError } from "./compile.js";
import { evaluate, inDomains, underPrefix, type EvalInput } from "./evaluate.js";

const input = (over: Partial<EvalInput> = {}): EvalInput => ({
  agent: "support-bot",
  tool: "email__send_email",
  labels: ["sends_external"],
  args: {},
  session: {},
  agentState: {},
  ...over,
});

/** Policy with one allow-everything rule plus the given rule. */
const withRule = (rule: Record<string, unknown>) =>
  compilePolicy({
    version: 1,
    rules: [
      { id: "allow-all", effect: "allow" },
      { id: "under-test", effect: "deny", ...rule },
    ],
  });

/** Does the deny rule `under-test` fire for these args? */
const fires = (when: Record<string, unknown>, args: Record<string, unknown>, session = {}) =>
  evaluate(withRule({ when }), input({ args, session })).ruleId === "under-test";

describe("decisions", () => {
  it("denies by default when nothing matches", () => {
    const d = evaluate(compilePolicy({ version: 1 }), input());
    expect(d).toMatchObject({ effect: "deny", ruleId: "default-deny", matched: [] });
  });

  it("deny beats require_approval beats allow, whatever the order", () => {
    const rules = [
      { id: "a-allow", effect: "allow" },
      { id: "b-approve", effect: "require_approval" },
      { id: "c-deny", effect: "deny" },
    ];
    const d = evaluate(compilePolicy({ version: 1, rules }), input());
    expect(d.effect).toBe("deny");
    expect(d.ruleId).toBe("c-deny");
    expect(d.matched.map((m) => m.id)).toEqual(["a-allow", "b-approve", "c-deny"]);
  });

  it("explains with the rule description", () => {
    const p = compilePolicy({
      version: 1,
      rules: [{ id: "r", effect: "deny", description: "No external email." }],
    });
    expect(evaluate(p, input()).reason).toBe("No external email.");
  });

  it("agent shorthand allows listed tools (globs) for that agent only", () => {
    const p = compilePolicy({
      version: 1,
      agents: { "support-bot": { tools: ["email__read_*", "files__read_file"] } },
    });
    expect(evaluate(p, input({ tool: "email__read_inbox" })).effect).toBe("allow");
    expect(evaluate(p, input({ tool: "email__send_email" })).effect).toBe("deny");
    expect(evaluate(p, input({ agent: "other", tool: "files__read_file" })).effect).toBe("deny");
  });

  it("matches on tool, agent and labels", () => {
    const p = compilePolicy({
      version: 1,
      rules: [
        { id: "allow-all", effect: "allow" },
        { id: "senders", effect: "require_approval", match: { labels_any: ["sends_external"] } },
        {
          id: "both",
          effect: "deny",
          match: { agent: "intern-*", labels_all: ["reads_private", "sends_external"] },
        },
      ],
    });
    expect(evaluate(p, input()).ruleId).toBe("senders");
    expect(evaluate(p, input({ labels: ["reads_private"] })).ruleId).toBe("allow-all");
    expect(
      evaluate(p, input({ agent: "intern-7", labels: ["reads_private", "sends_external"] })).ruleId,
    ).toBe("both");
  });

  it("carries mode and version", () => {
    const p = compilePolicy({ version: 1, mode: "dry_run", rules: [{ id: "x", effect: "deny" }] });
    const d = evaluate(p, input());
    expect(d.mode).toBe("dry_run");
    expect(d.policyVersion).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("operators", () => {
  it.each([
    // [condition, args, deny rule fires?]
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: "bob@acme.test" }, false],
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: "x@evil.test" }, true],
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: "Bob <bob@ACME.test>" }, false],
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: "bob@acme.test.evil.test" }, true],
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: "bob@acme.test, x@evil.test" }, true],
    // ANY external recipient in a list fires the deny...
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: ["a@acme.test", "x@evil.test"] }, true],
    // ...a missing or empty recipient list too (no proof it stays internal).
    [{ "args.to": { not_domain_in: ["acme.test"] } }, {}, true],
    [{ "args.to": { not_domain_in: ["acme.test"] } }, { to: [] }, true],
    [{ "args.to": { not_domain_in: ["*.acme.test"] } }, { to: "a@eu.acme.test" }, false],
    [{ "args.to": { not_domain_in: ["*.acme.test"] } }, { to: "a@acme.test" }, true],
    [{ "args.amount": { gt: 100 } }, { amount: 150 }, true],
    [{ "args.amount": { gt: 100 } }, { amount: 100 }, false],
    [{ "args.amount": { gt: 100 } }, { amount: "150" }, false],
    [{ "args.amount": { gte: 10, lte: 20 } }, { amount: 15 }, true],
    [{ "args.amount": { gte: 10, lte: 20 } }, { amount: 25 }, false],
    [{ "args.mode": { in: ["a", "b"] } }, { mode: "a" }, true],
    [{ "args.mode": { not_in: ["a", "b"] } }, { mode: "c" }, true],
    [{ "args.mode": { not_in: ["a", "b"] } }, { mode: ["a", "c"] }, true],
    [{ "args.query": { regex: "SELECT .*" } }, { query: "SELECT 1" }, true],
    // Regexes are full-match: a suffix can't sneak past an allowlist pattern.
    [{ "args.query": { regex: "SELECT .*" } }, { query: "x; SELECT 1" }, false],
    [{ "args.query": { not_regex: "[a-z]+" } }, { query: "abc1" }, true],
    [{ "args.opts": { eq: { a: 1, b: [2] } } }, { opts: { b: [2], a: 1 } }, true],
    [{ "args.opts": { eq: { a: 1 } } }, { opts: { a: 2 } }, false],
    [{ "args.cc": { exists: true } }, { cc: "x@y.test" }, true],
    [{ "args.cc": { exists: false } }, {}, true],
    [{ "args.meta.0.kind": { eq: "secret" } }, { meta: [{ kind: "secret" }] }, true],
    [{ "args.meta.5.kind": { eq: "secret" } }, { meta: [{ kind: "secret" }] }, false],
  ])("%j on %j -> fires=%s", (when, args, expected) => {
    expect(fires(when, args)).toBe(expected);
  });

  it("session conditions and contains", () => {
    const when = { "session.used_labels": { contains: "reads_private" } };
    expect(fires(when, {}, { used_labels: ["reads_private"] })).toBe(true);
    expect(fires(when, {}, { used_labels: [] })).toBe(false);
    expect(fires(when, {}, {})).toBe(false);
    expect(fires({ "session.used_labels": { not_contains: "x" } }, {}, {})).toBe(true);
  });

  it("agent-level conditions", () => {
    const p = withRule({ when: { "agent.calls_last_minute": { gt: 10 } } });
    expect(evaluate(p, input({ agentState: { calls_last_minute: 11 } })).ruleId).toBe("under-test");
    expect(evaluate(p, input({ agentState: { calls_last_minute: 10 } })).ruleId).toBe("allow-all");
  });

  it("does not resolve inherited properties", () => {
    expect(fires({ "args.toString": { exists: true } }, {})).toBe(false);
    const args = JSON.parse('{"__proto__": {"to": "x@evil.test"}}') as Record<string, unknown>;
    expect(fires({ "args.to": { exists: true } }, args)).toBe(false);
  });
});

describe("path prefixes (traversal)", () => {
  const home = { prefixes: ["/home/alice"], relativeTo: "/home/alice" };
  it.each([
    ["/home/alice/notes/todo.md", true],
    ["/home/alice", true],
    ["notes/todo.md", true],
    ["/home/alice/../../etc/passwd", false],
    ["../../etc/passwd", false],
    ["/home/alice2/secret", false],
    ["/etc/passwd", false],
    ["\\home\\alice\\notes", true],
    ["/home/alice/\0/x", false],
    ["", false],
  ])("%j under /home/alice -> %s", (path, expected) => {
    expect(underPrefix(home, path)).toBe(expected);
  });

  it("without relative_to, relative paths never count as inside", () => {
    expect(underPrefix({ prefixes: ["/home/alice"], relativeTo: undefined }, "notes/x")).toBe(
      false,
    );
  });
});

describe("domains", () => {
  it.each([
    ["bob@acme.test", true],
    ["Bob Smith <bob@acme.test>", true],
    ["bob@acme.test.", true],
    ["bob@evil.test", false],
    ["bob@acme.test@evil.test", false],
    ["<a@acme.test> <b@evil.test>", false],
    ["not an address", false],
    [42, false],
  ])("%j in [acme.test] -> %s", (value, expected) => {
    expect(inDomains(["acme.test"], value)).toBe(expected);
  });
});

describe("loading and validation", () => {
  it("parses YAML", () => {
    const p = loadPolicy(`
version: 1
rules:
  - id: no-external-email
    effect: deny
    match: { tool: email__send_email }
    when:
      args.to: { not_domain_in: [acme.test] }
`);
    expect(p.rules.map((r) => r.id)).toEqual(["no-external-email"]);
  });

  const invalid = (raw: unknown) => {
    try {
      compilePolicy(raw);
    } catch (err) {
      expect(err).toBeInstanceOf(PolicyError);
      return (err as PolicyError).issues.join("\n");
    }
    throw new Error("expected PolicyError");
  };

  it.each([
    [{ version: 2 }, "version"],
    [{ version: 1, rules: [{ id: "x", effect: "maybe" }] }, "rules.0.effect"],
    [{ version: 1, rules: [{ id: "Bad Id", effect: "deny" }] }, "rules.0.id"],
    [{ version: 1, rules: [{ id: "x", effect: "deny", whn: {} }] }, "rules.0"],
    [{ version: 1, rules: [{ id: "x", effect: "deny", when: { to: { eq: 1 } } }] }, "args.<field>"],
    [
      { version: 1, rules: [{ id: "x", effect: "deny", when: { "args.a": { like: 1 } } }] },
      "args.a",
    ],
    [
      { version: 1, rules: [{ id: "x", effect: "deny", when: { "args.a": {} } }] },
      "at least one operator",
    ],
    [
      { version: 1, rules: [{ id: "x", effect: "deny", match: { labels_any: ["telepathy"] } }] },
      "labels_any",
    ],
    [
      {
        version: 1,
        rules: [{ id: "x", effect: "deny", when: { "args.to": { domain_in: ["ACME.test"] } } }],
      },
      "lowercase domain",
    ],
  ])("rejects %j (mentions %s)", (raw, mention) => {
    expect(invalid(raw)).toContain(mention);
  });

  it.each([
    [{ regex: "(a+)+$" }, "nested quantifiers"],
    [{ regex: "(\\w*)*" }, "nested quantifiers"],
    [{ regex: "(a)\\1" }, "backreferences"],
    [{ regex: "[" }, "invalid regex"],
    [{ regex: "a".repeat(300) }, "longer than"],
    [{ path_prefix: ["relative/dir"] }, "absolute path"],
  ])("rejects unsafe condition %j", (cond, mention) => {
    expect(
      invalid({ version: 1, rules: [{ id: "x", effect: "deny", when: { "args.a": cond } }] }),
    ).toContain(mention);
  });

  it("rejects duplicate ids and prototype paths, all at once", () => {
    const issues = invalid({
      version: 1,
      rules: [
        { id: "dup", effect: "deny" },
        { id: "dup", effect: "deny", when: { "args.__proto__": { exists: true } } },
      ],
    });
    expect(issues).toContain("duplicate rule id");
    expect(issues).toContain("__proto__");
  });

  it.each([
    [{ id: "r", effect: "allow_with_redaction" }, "redact is required"],
    [{ id: "r", effect: "allow", redact: { patterns: ["email"] } }, "only allowed with it"],
    [{ id: "r", effect: "allow_with_redaction", redact: {} }, "patterns or fields"],
    [{ id: "r", effect: "allow_with_redaction", redact: { fields: ["a..b"] } }, "field path"],
  ])("rejects a redaction rule that could silently allow: %j", (rule, mention) => {
    expect(invalid({ version: 1, rules: [rule] })).toContain(mention);
  });

  it.each([
    [{ select_only: false, schemas: ["a"] }, "select_only"],
    [{ select_only: true, schemas: ["null"] }, "'null'"],
    [{ select_only: true, schemas: ["Analytics"] }, "lowercase"],
  ])("rejects sql spec %j", (sql, mention) => {
    expect(
      invalid({ version: 1, rules: [{ id: "x", effect: "deny", when: { "args.q": { sql } } }] }),
    ).toContain(mention);
  });

  it("version hash changes with content and ignores key order", () => {
    const a = compilePolicy({ version: 1, rules: [{ id: "x", effect: "deny" }] });
    const b = compilePolicy({ rules: [{ effect: "deny", id: "x" }], version: 1 });
    const c = compilePolicy({ version: 1, rules: [{ id: "y", effect: "deny" }] });
    expect(a.version).toBe(b.version);
    expect(a.version).not.toBe(c.version);
  });
});

describe("allow_with_redaction", () => {
  const policy = compilePolicy({
    version: 1,
    rules: [
      { id: "allow-all", effect: "allow" },
      {
        id: "mask-emails",
        effect: "allow_with_redaction",
        match: { tool: "db__query" },
        redact: { patterns: ["email"] },
      },
      {
        id: "mask-salary",
        effect: "allow_with_redaction",
        match: { tool: "db__*" },
        redact: { patterns: ["email", "secret"], fields: ["salary"] },
      },
    ],
  });

  it("wins over allow and combines every matching rule's masking", () => {
    const d = evaluate(policy, input({ tool: "db__query" }));
    expect(d.effect).toBe("allow_with_redaction");
    expect(d.redact).toEqual({ patterns: ["email", "secret"], fields: [["salary"]] });
  });

  it("sets nothing to redact when no redaction rule matched", () => {
    expect(evaluate(policy, input({ tool: "email__send_email" })).redact).toBeUndefined();
  });
});

describe("properties", () => {
  const ruleArb = fc.record({
    id: fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/),
    effect: fc.constantFrom("allow", "require_approval", "deny"),
    match: fc.record({ tool: fc.constantFrom("email__*", "files__*", "*", "email__send_email") }),
  });
  const rulesArb = fc.uniqueArray(ruleArb, { selector: (r) => r.id, maxLength: 8 });
  const toolArb = fc.constantFrom("email__send_email", "email__read_inbox", "files__read_file");

  it("decisions do not depend on rule order (determinism)", async () => {
    await fc.assert(
      fc.property(rulesArb, toolArb, fc.integer(), (rules, tool, seed) => {
        const shuffled = [...rules].sort(
          (a, b) => ((a.id.charCodeAt(0) * seed) % 7) - ((b.id.charCodeAt(0) * seed) % 7),
        );
        const one = evaluate(compilePolicy({ version: 1, rules }), input({ tool }));
        const two = evaluate(compilePolicy({ version: 1, rules: shuffled }), input({ tool }));
        expect({ ...two, policyVersion: one.policyVersion }).toEqual(one);
      }),
    );
  });

  it("adding a deny rule never turns a deny into something weaker (monotonic)", async () => {
    await fc.assert(
      fc.property(rulesArb, toolArb, (rules, tool) => {
        const before = evaluate(compilePolicy({ version: 1, rules }), input({ tool }));
        const after = evaluate(
          compilePolicy({
            version: 1,
            rules: [...rules, { id: "zz-extra-deny", effect: "deny", match: { tool } }],
          }),
          input({ tool }),
        );
        expect(after.effect).toBe("deny");
        if (before.effect === "deny") expect(after.effect).toBe("deny");
      }),
    );
  });

  it("with no allow-type rule matching, the answer is never allow", async () => {
    await fc.assert(
      fc.property(rulesArb, toolArb, (rules, tool) => {
        const onlyRestrictive = rules.filter((r) => r.effect !== "allow");
        const d = evaluate(compilePolicy({ version: 1, rules: onlyRestrictive }), input({ tool }));
        expect(d.effect).not.toBe("allow");
      }),
    );
  });
});
