import { isRecord } from "@kiji-kinetics/std";
import {
  type JevFeaturesView,
  type JevPaidUseCommand,
  parseJevFeaturesView,
} from "@kiji-kinetics/control-api/portal/jev-features";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

export async function readJevFeatures(
  organisationId: string,
): Promise<JevFeaturesView> {
  const raw = await controlRead(
    `/v1/control/organisations/${encodeURIComponent(organisationId)}/jev-features`,
  );
  return parseJevFeaturesView(isRecord(raw) ? raw.value : null);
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
