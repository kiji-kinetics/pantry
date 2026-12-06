import type { ChatEffort } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "../../language-state";

const MESSAGES = defineMessages({
  en: {
    label: { low: "Fast", medium: "Balanced", high: "Deep reasoning" },
    low: "Use less time for simple tasks.",
    mediumChat: "The default for most tasks.",
    mediumSlack: "A balanced speed and depth.",
    high: "Spend more time on complex work.",
  },
  ja: {
    label: { low: "高速", medium: "バランス", high: "じっくり考える" },
    low: "簡単な作業に時間をかけません。",
    mediumChat: "ほとんどの作業に合う標準の設定です。",
    mediumSlack: "速さと深さのバランスを取ります。",
    high: "複雑な作業に時間をかけます。",
  },
});

/** The names of the reasoning efforts in Portal chat and for Slack answers. */
export function effortLabel(effort: ChatEffort): string {
  return MESSAGES[portalLanguage()].label[effort];
}

/**
 * The hint under each effort. A new Portal chat starts on Balanced, so its
 * hint says that. Slack answers start on "Standard", the level of the
 * source, so the Slack hint for Balanced does not claim the default.
 */
export function effortDescription(
  effort: ChatEffort,
  surface: "chat" | "slack",
): string {
  const messages = MESSAGES[portalLanguage()];
  switch (effort) {
    case "low":
      return messages.low;
    case "medium":
      return surface === "chat" ? messages.mediumChat : messages.mediumSlack;
    case "high":
      return messages.high;
  }
}
