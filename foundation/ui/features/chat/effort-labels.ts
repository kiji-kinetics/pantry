import type { ChatEffort } from "@kiji-kinetics/control-api";
import { defineMessages } from "@kiji-kinetics/std/language";
import { portalLanguage } from "../../language-state";

/**
 * The reasoning tiers carry the model providers' own names (`low`, `medium`,
 * `high`, `xhigh`, `max`), so a person who knows a tier from Claude, ChatGPT
 * or Gemini finds the same one here.
 */
const MESSAGES = defineMessages({
  en: {
    label: {
      low: "Low",
      medium: "Medium",
      high: "High",
      xhigh: "Extra high",
      max: "Max",
    },
    low: "The shortest reasoning, for simple tasks.",
    mediumChat: "The default for most tasks.",
    mediumSlack: "A balance of speed and depth.",
    high: "More reasoning, for complex work.",
    xhigh: "Long reasoning, for the hardest work.",
    max: "The deepest reasoning. It takes the most time.",
  },
  ja: {
    label: {
      low: "低",
      medium: "中",
      high: "高",
      xhigh: "超高",
      max: "最大",
    },
    low: "簡単な作業向けに、短く考えます。",
    mediumChat: "ほとんどの作業に合う標準の設定です。",
    mediumSlack: "速さと深さのバランスを取ります。",
    high: "複雑な作業向けに、長く考えます。",
    xhigh: "特に難しい作業向けに、さらに長く考えます。",
    max: "最も深く考えます。時間が最もかかります。",
  },
});

/** The names of the reasoning tiers in Portal chat and for Slack answers. */
export function effortLabel(effort: ChatEffort): string {
  return MESSAGES[portalLanguage()].label[effort];
}

/**
 * The hint under each tier. A new Portal chat starts on Medium when the
 * model offers it, so its hint says that. Slack answers start on "Standard",
 * the level of the source, so the Slack hint for Medium does not claim the
 * default.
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
    case "xhigh":
      return messages.xhigh;
    case "max":
      return messages.max;
  }
}
