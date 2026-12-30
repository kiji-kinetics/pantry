import { isRecord } from "@kiji-kinetics/std";

import type { ChatEffort } from "./chat.ts";

export const SLACK_REASONING_EFFORTS = [
  "low",
  "medium",
  "high",
] as const satisfies readonly ChatEffort[];

export type SlackReasoningEffort = (typeof SLACK_REASONING_EFFORTS)[number];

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
