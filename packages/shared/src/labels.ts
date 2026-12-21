/**
 * Capability labels (FR3). Tools are labelled in the gateway config; policies refer to
 * labels, so one rule (e.g. "no external send after reading private data") covers every
 * tool that can do it. A tool with no labels is treated as having all of them.
 */
export const CAPABILITY_LABELS = [
  "reads_private",
  "ingests_untrusted",
  "sends_external",
  "destructive",
  "spends_money",
] as const;

export type CapabilityLabel = (typeof CAPABILITY_LABELS)[number];
