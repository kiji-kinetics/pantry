import type { CapabilityMode } from "@kiji-kinetics/contracts";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { findCapability } from "./capability-catalogue";

type Words = Readonly<{ en: string; ja: string }>;

export const MODE_NAMES: Readonly<Record<CapabilityMode, Words>> = {
  enabled: { en: "Allowed", ja: "許可" },
  approval_required: { en: "Ask first", ja: "事前に確認" },
  disabled: { en: "Off", ja: "オフ" },
};

export function capabilityWords(capabilityId: string): Words {
  const en = findCapability(capabilityId)?.label ?? capabilityId;
  return { en, ja: CAPABILITY_TEXTS.in("ja", en) };
}
