# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue or pull request.

On GitHub, open this repository's **Security** tab and choose **Report a vulnerability**. Only you and the maintainer can see the report.

Please include:

- what an attacker can do, and what access they need first;
- steps to reproduce it: a policy, a tool call or a failing test is ideal;
- the commit you tested.

Use only systems you own. Every upstream in this repository is simulated, so the [one-command demo](README.md#one-command-demo) is a safe place to reproduce a problem.

Seki is maintained by one person, so there is no guaranteed response time and no bug bounty. Please allow time for a fix before you publish details.

## Supported versions

Only the latest release gets security fixes. They ship as a new version, listed in the [changelog](CHANGELOG.md).

## Scope

**In scope:** anything that breaks a guarantee in the [threat model](docs/threat-model.md). For example:

- a call that runs although the policy denies it, or without the approval it needs;
- an approval or a tool pin reused for a different call or definition;
- a way around authentication, or access to another agent's session;
- a call that runs with no audit record, or tampering that `seki audit verify` should detect but does not;
- secrets that reach logs or audit records in a format Seki is meant to mask.

**Already known:** the threat model's [known gaps](docs/threat-model.md#known-gaps) and the README's [limitations](README.md#limitations). A new way to exploit one is still worth reporting.

**Not a vulnerability by itself:** a model being fooled by prompt injection. Seki limits what a fooled model can do; it does not detect the injection. If the injection gets an action past a policy that should stop it, please report it.
