import type { JevFeatureCommand } from "@kiji-kinetics/control-api/portal/jev-features";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";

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
