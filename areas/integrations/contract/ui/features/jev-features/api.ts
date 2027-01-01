import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import {
  type JevFeatureCommand,
  type JevFeaturesView,
  type JevPaidUseCommand,
  parseJevFeaturesView,
} from "@kiji-kinetics/control-api/portal/jev-features";
import {
  controlRead,
  controlRefusal,
  controlRefusalCode,
} from "@kiji-kinetics/control/portal/control-client";
import {
  operationRefusalWords,
  requestOperation,
} from "@kiji-kinetics/control/portal/operation-client";
import { JEV_MESSAGES } from "./messages";

class JevSettingsUnavailable extends Error {}

export async function readJevFeatures(
  organisationId: string,
): Promise<JevFeaturesView> {
  const raw = await controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/jev-features`,
  );
  if (!isRecord(raw) || raw.ok !== true)
    throw new JevSettingsUnavailable("Jev settings are unavailable.");
  return parseJevFeaturesView(raw.value);
}

export async function changeJevFeature(
  organisationId: string,
  command: JevFeatureCommand,
): Promise<void> {
  await requestOperation(
    organisationId,
    "jev_feature.set",
    { mode: null, ...command },
    crypto.randomUUID(),
  );
}

export async function changeJevPaidUse(
  organisationId: string,
  command: JevPaidUseCommand,
): Promise<void> {
  await requestOperation(
    organisationId,
    "jev_paid_use.set",
    command,
    crypto.randomUUID(),
  );
}

export function jevFeatureErrorMessage(
  error: unknown,
  language: Language,
  forbidden: "adminOnlySwitch" | "ownerOnlyPaidUse" = "adminOnlySwitch",
): string {
  const messages = JEV_MESSAGES[language];
  const words = operationRefusalWords(error);
  if (words !== null) return words[language];
  if (error instanceof JevSettingsUnavailable)
    return messages.settingsUnavailable;
  if (controlRefusal(error)?.status === 403) return messages[forbidden];
  if (controlRefusalCode(error) === "jev_features_unavailable")
    return messages.featuresUnavailable;
  return error instanceof Error ? error.message : messages.changeFailed;
}
