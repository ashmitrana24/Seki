# ADR 0024: Slack alerts for held calls

- Status: accepted
- Date: 2026-12-27

## Context

A held call waits 25 seconds, and its request expires after 10 minutes. Until now an operator had to be looking at the dashboard to notice one, so a call nobody saw was a call denied.

## Decision

- **A Slack incoming webhook**, configured with `notifications.slackWebhookUrl`. The URL is a credential, so it comes from the environment like upstream headers, is only used over HTTPS, follows no redirect and is cut out of logged errors.
- **The alert links to the dashboard.** The approver signs in there and sees the exact call. After sign-in the dashboard returns to the linked page, and only ever to one of its own pages.
- **No arguments in the message.** They may be private, and a Slack channel has other readers and its own retention. The alert names the agent, tool, rule and reason, as plain text that Slack does not scan for links or mentions.
- **Alerts run beside the calls.** They never delay or decide one. If Slack is down, the call is still held.
- **The approvals table is the queue.** A request is marked `notified_at` only after Slack accepted the message, and failures are retried with backoff. An outage or a restart delays an alert but does not lose it.
- **At most one message per second.** Calls held meanwhile share the next message, so an agent cannot flood the channel.

## Alternatives considered

- **Approve buttons in Slack**: faster, but Slack must reach the gateway from the internet, and each Slack user must be matched to an operator. Can be added later.
- **Mark first, then send**: never repeats an alert, but a crash in between loses one. A repeated alert is harmless; a lost one means a denied call.
- **A generic webhook, Discord, email**: left out until someone needs them.

## Consequences

- A crash right after sending can repeat an alert.
- The gateway makes one more kind of outbound connection, to the configured webhook only.
- An alert can arrive after the 25-second hold. The agent then has to retry the call, as before.

## Interview answer (30 seconds)

"Alerts are a side channel, so the rule is that they can fail without touching the decision. The approvals table doubles as the queue: I mark a request as announced only after Slack accepts it, so an outage delays the alert instead of losing it. The message carries no arguments, just a link, because the approver should see the real call in the dashboard and Slack shouldn't get a copy of private data."
