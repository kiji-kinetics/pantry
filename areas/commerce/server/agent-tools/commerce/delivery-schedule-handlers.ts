import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { assertNever } from "@kiji-kinetics/std";
import {
  stepDone,
  stepRefused,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";

import {
  changeShopDeliverySchedule,
  readShopDeliverySchedule,
  type DeliveryScheduleChange,
  type DeliverySchedulePatch,
  type ShopDeliverySchedule,
} from "../../delivery-schedule";
import { prepareStaffPageWork, readShopSetting } from "./read-support";

/** The delivery schedule for the Portal chat agent (Plan 190 phase 1). */
export async function readDeliveryScheduleForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ schedule: ShopDeliverySchedule | null }>> {
  const work = await scheduleWork(context, "operator");
  return readShopSetting(context, work, "delivery schedule", async () => {
    const schedule = await readShopDeliverySchedule(work.context);
    if (schedule === null) return null;
    return { schedule: schedule === "none" ? null : schedule };
  });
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
      result: ({ revision }) =>
        `The delivery schedule is saved${revision === undefined ? "" : ` at revision ${String(revision)}`}. The checkout page offers its dates now. Call delivery_schedule_read to see it.`,
      run: async () => {
        const saved = await changeShopDeliverySchedule(work.context, patch);
        return saved.ok
          ? stepDone({ revision: saved.schedule.revision })
          : stepRefused(scheduleRefusal(saved));
      },
      // The checkout page reads the dates when a buyer opens it.
      settled: () => Promise.resolve(),
    },
  };
}

function scheduleWork(
  { env, execution, lease, assignment }: SessionToolContext,
  role: "operator" | "admin",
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

/** What the agent reads about a change that did not happen. */
function scheduleRefusal(
  changed: Extract<DeliveryScheduleChange, { ok: false }>,
): string {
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
