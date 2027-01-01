import { CAPABILITY_CATALOGUE } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { CapabilityMode } from "@kiji-kinetics/contracts";
import type { OperationWords } from "@kiji-kinetics/control-api";
import { CAPABILITY_TEXTS } from "@kiji-kinetics/control-api/texts/capabilities";

export const MODE_NAMES: Readonly<Record<CapabilityMode, OperationWords>> = {
  enabled: { en: "Allowed", ja: "許可" },
  approval_required: { en: "Ask first", ja: "事前に確認" },
  disabled: { en: "Off", ja: "オフ" },
};

export function capabilityName(capabilityId: string): OperationWords {
  const en =
    CAPABILITY_CATALOGUE.find((each) => each.capabilityId === capabilityId)
      ?.label ?? capabilityId;
  return { en, ja: CAPABILITY_TEXTS.in("ja", en) };
}
