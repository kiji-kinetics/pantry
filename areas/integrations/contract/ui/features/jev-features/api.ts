import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import {
  type JevFeatureCommand,
  type JevFeaturesView,
  type JevPaidUseCommand,
  parseJevFeaturesView,
} from "@kiji-kinetics/control-api/portal/jev-features";
import {
  ControlApiError,
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { JEV_MESSAGES, type JevMessages } from "./messages";

class JevRefusal extends Error {
  constructor(readonly reason: JevRefusalReason) {
    super(JEV_MESSAGES.en[reason]);
  }
}

type JevRefusalReason = keyof Pick<
  JevMessages,
  | "ownerOnlyPaidUse"
  | "paidUseInvalid"
  | "paymentSetupRequired"
  | "settingsUnavailable"
>;

function jevFeaturesPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}/jev-features`;
}

export async function readJevFeatures(
  organisationId: string,
): Promise<JevFeaturesView> {
  return parseJevFeaturesView(
    answerValue(await controlRead(jevFeaturesPath(organisationId))),
  );
}

export async function changeJevFeature(
  organisationId: string,
  command: JevFeatureCommand,
): Promise<JevFeaturesView> {
  return parseJevFeaturesView(
    answerValue(
      await controlMutation(
        jevFeaturesPath(organisationId),
        "POST",
        command,
        undefined,
        { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
      ),
    ),
  );
}

export async function changeJevPaidUse(
  organisationId: string,
  command: JevPaidUseCommand,
): Promise<JevFeaturesView> {
  try {
    return parseJevFeaturesView(
      answerValue(
        await controlMutation(
          `${jevFeaturesPath(organisationId)}/paid-use`,
          "POST",
          command,
          undefined,
          { kind: "prepared", idempotencyKey: `portal-${crypto.randomUUID()}` },
        ),
      ),
    );
  } catch (error) {
    if (error instanceof ControlApiError && error.status === 404)
      throw new JevRefusal("ownerOnlyPaidUse");
    if (
      error instanceof ControlApiError &&
      isRecord(error.details) &&
      error.details.error === "jev_paid_use_invalid"
    )
      throw new JevRefusal("paidUseInvalid");
    if (
      error instanceof ControlApiError &&
      isRecord(error.details) &&
      error.details.error === "jev_payment_setup_required"
    )
      throw new JevRefusal("paymentSetupRequired");
    throw error;
  }
}

function answerValue(raw: unknown): unknown {
  if (!isRecord(raw) || raw.ok !== true)
    throw new JevRefusal("settingsUnavailable");
  return raw.value;
}

export function jevFeatureErrorMessage(
  error: unknown,
  language: Language,
): string {
  const messages = JEV_MESSAGES[language];
  if (error instanceof JevRefusal) return messages[error.reason];
  const code =
    error instanceof ControlApiError &&
    isRecord(error.details) &&
    typeof error.details.error === "string"
      ? error.details.error
      : null;
  if (error instanceof ControlApiError && error.status === 403)
    return messages.adminOnlySwitch;
  switch (code) {
    case "jev_key_unavailable":
      return messages.keyUnavailable;
    case "jev_feature_source_unavailable":
      return messages.sourceUnavailable;
    case "jev_feature_invalid":
      return messages.changeInvalid;
    case "jev_features_unavailable":
      return messages.featuresUnavailable;
    default:
      return error instanceof Error ? error.message : messages.changeFailed;
  }
}
