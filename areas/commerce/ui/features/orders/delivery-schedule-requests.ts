import {
  parseCommerceDeliverySchedulePolicyV1,
  type CommerceDeliverySchedulePolicyV1,
} from "@kiji-kinetics/commerce-contracts/records/api-delivery-schedule";
import { controlRead } from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

export type DeliveryPolicy = CommerceDeliverySchedulePolicyV1;

export type DeliverySchedule = Readonly<{
  revision: number;
  policy: DeliveryPolicy;
}>;

function schedulePath(organisationId: string): string {
  return controlPath(organisationId, "commerce/delivery-schedule");
}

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
