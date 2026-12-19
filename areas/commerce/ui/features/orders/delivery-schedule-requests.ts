import {
  parseCommerceDeliverySchedulePolicyV1,
  type CommerceDeliverySchedulePolicyV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

/** The delivery schedule's calls to the Platform (Plan 190 phase 1). */

export type DeliveryPolicy = CommerceDeliverySchedulePolicyV1;

export type DeliverySchedule = Readonly<{
  revision: number;
  policy: DeliveryPolicy;
}>;

function schedulePath(organisationId: string): string {
  return controlPath(organisationId, "commerce/delivery-schedule");
}

/** Null: the shop has no storefront that ships. */
export async function readDeliverySchedule(
  organisationId: string,
  signal: AbortSignal,
): Promise<DeliverySchedule | null> {
  const raw = await controlRead(schedulePath(organisationId), signal);
  if (isRecord(raw) && raw.schedule === null) return null;
  const schedule = isRecord(raw) && isRecord(raw.schedule) ? raw.schedule : {};
  const policy = parseCommerceDeliverySchedulePolicyV1(schedule.policy);
  if (!policy.ok || !isNonNegativeInteger(schedule.revision))
    throw new Error("The delivery schedule answer is not valid.");
  return { revision: schedule.revision, policy: policy.value };
}

export async function saveDeliverySchedule(
  organisationId: string,
  change: Readonly<{ expectedRevision: number; policy: DeliveryPolicy }>,
  idempotencyKey: string,
): Promise<void> {
  await controlMutation(
    schedulePath(organisationId),
    "PUT",
    change,
    undefined,
    { kind: "prepared", idempotencyKey },
  );
}
