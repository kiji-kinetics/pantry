import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";
import { findCapability } from "./capability-catalogue";

export function capabilityWords(
  capabilityId: string,
): Readonly<{ en: string; ja: string }> {
  const en = findCapability(capabilityId)?.label ?? capabilityId;
  return { en, ja: CAPABILITY_TEXTS.in("ja", en) };
}
