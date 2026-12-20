import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { assertNever } from "@kiji-kinetics/std";
import type { ToolEffect } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";

import {
  changeShopDeliverySchedule,
  readShopDeliverySchedule,
  type DeliveryScheduleChange,
  type DeliverySchedulePatch,
  type ShopDeliverySchedule,
} from "../../delivery-schedule";
import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
} from "./read-support";

/** The delivery schedule for the Portal chat agent (Plan 190 phase 1). */
export async function readDeliveryScheduleForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ schedule: ShopDeliverySchedule | null }>> {
  const { storage, execution, lease } = context;
  const work = await scheduleWork(context, "staff");
  await requireSessionExecution(execution, lease);
  const [schedule, revision] = await Promise.all([
    readShopDeliverySchedule(work.context),
    work.context.client.readMerchantRevision(work.context.merchantId),
  ]);
  await requireSessionExecution(execution, lease);
  if (schedule === null || !revision.ok)
    throw new Error("delivery schedule unavailable");
  const value = { schedule: schedule === "none" ? null : schedule };
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    revision.value.merchantRevision,
    "delivery schedule",
  );
  return value;
}

export async function setDeliveryScheduleForEmbeddedHarness(
  context: SessionToolContext,
  patch: DeliverySchedulePatch,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { execution, lease } = context;
  const work = await scheduleWork(context, "admin");
  return {
    kind: "staff_page",
    work,
    unavailable: "delivery schedule information-flow authority unavailable",
    effect: {
      sink: {
        kind: "tool_effect" as const,
        destinationAuthority: lease.requestAuthority,
        capabilityId: CAPABILITY_KEYS.commerceDeliveryScheduleManage,
        integrationAccountId: "platform",
        resourceScope: "delivery-schedule:shop",
        approvalSatisfied: false,
      },
      route: `/v1/control/organisations/${execution.scope.organisationId}/commerce/delivery-schedule`,
      operation: "delivery_schedule.set",
      body: patch,
      operationId,
      result:
        "The delivery schedule changed. The checkout page offers the new dates now. Call delivery_schedule_read to see it.",
      run: async () =>
        scheduleRefusal(await changeShopDeliverySchedule(work.context, patch)),
      // The checkout page reads the dates when a buyer opens it.
      settled: () => Promise.resolve(),
    },
  };
}

function scheduleWork(
  { env, execution, lease, assignment }: SessionToolContext,
  role: "staff" | "admin",
): Promise<StaffPageWork> {
  return prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "delivery schedule",
    role,
  );
}

/** What the agent reads about a change that did not happen, or null if it did. */
function scheduleRefusal(changed: DeliveryScheduleChange): string | null {
  if (changed.ok) return null;
  switch (changed.code) {
    case "commerce_unavailable":
      throw new Error("delivery schedule unavailable");
    case "delivery_no_shipping":
      return "The shop has no storefront that ships, so it has no delivery schedule. Nothing changed.";
    case "delivery_schedule_invalid":
      return "The shop refused this schedule. Nothing changed. Check each value.";
    case "delivery_schedule_changed":
      return "Another person changed the delivery schedule at the same time. Nothing changed. Call delivery_schedule_read before you try again.";
    default:
      return assertNever(changed.code);
  }
}
