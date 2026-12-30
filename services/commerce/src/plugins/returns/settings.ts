import type { CommercePluginSettingsV1 } from "@kiji-kinetics/commerce-client";

import type { BuiltInPluginSettings } from "../plugin-state.ts";

const DAY_MS = 24 * 60 * 60 * 1_000;

export const RETURNS_SETTINGS: BuiltInPluginSettings = {
  defaults: { returnWindowDays: 30 },
  problem: (settings) => {
    const days = settings.returnWindowDays;
    return typeof days === "number" && days >= 0 && days <= 365
      ? undefined
      : "returnWindowDays";
  },
};

export function returnWindowMs(settings: CommercePluginSettingsV1): number {
  return Number(settings.returnWindowDays) * DAY_MS;
}
