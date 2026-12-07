import { isRecord } from "@kiji-kinetics/std";

import type { ChatEffort } from "./chat.ts";

/**
 * The tiers that the Slack setting can store. The CHECK list of the table
 * `organisation_slack_reasoning_effort` holds these three; `xhigh` and `max`
 * need a D1 patch before they join.
 */
export const SLACK_REASONING_EFFORTS = [
  "low",
  "medium",
  "high",
] as const satisfies readonly ChatEffort[];

export type SlackReasoningEffort = (typeof SLACK_REASONING_EFFORTS)[number];

/**
 * The reasoning effort that an owner or admin chose for Slack answers. `null`
 * is no choice: a Slack answer then uses the inference source's own level. A
 * choice that the source's model does not offer also leaves that level.
 */
type SlackReasoningEffortView = Readonly<{
  effort: SlackReasoningEffort | null;
}>;

export function isSlackReasoningEffort(
  raw: unknown,
): raw is SlackReasoningEffort {
  return raw === "low" || raw === "medium" || raw === "high";
}

export function parseSlackReasoningEffortView(
  raw: unknown,
): SlackReasoningEffortView | null {
  if (!isRecord(raw)) return null;
  if (raw.effort === null) return { effort: null };
  return isSlackReasoningEffort(raw.effort) ? { effort: raw.effort } : null;
}
