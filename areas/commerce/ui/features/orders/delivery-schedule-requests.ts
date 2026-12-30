import {
  parseCommerceDeliverySchedulePolicyV1,
  type CommerceDeliverySchedulePolicyV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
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

/** Saves the whole form through the operation `delivery_schedule.set` (FND-12). */
export async function saveDeliverySchedule(
  organisationId: string,
  {
    expectedRevision,
    policy,
  }: Readonly<{
    expectedRevision: number;
    policy: DeliveryPolicy;
  }>,
  idempotencyKey: string,
): Promise<void> {
  await requestOperation(
    organisationId,
    "delivery_schedule.set",
    {
      state: policy.state,
      preparationDays: policy.preparationDays,
      // The operation names "never", "each open day" and "no limit" with a
      // value, because null in its input is a field that does not change.
      cutoff: policy.cutoff ?? "none",
      shipWeekdays: policy.shipWeekdays ?? [],
      daysAhead: policy.daysAhead,
      shipDayCapacity: policy.shipDayCapacity ?? 0,
      timeSlots: policy.timeSlots,
      expectedRevision,
    },
    idempotencyKey,
  );
}
