import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  changeOrderAhead,
  orderAheadChangeRole,
  readOrderAheadWithOrders,
  type OrderAheadChangeResult,
  type OrderAheadPatch,
  type OrderAheadToolRead,
} from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { assertNever } from "@kiji-kinetics/std";
import {
  stepDone,
  stepRefused,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";

import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
} from "./read-support";

/**
 * Order ahead for the Portal chat agent (Plan 104). The agent reads the
 * settings and the orders that wait for a chosen time, and changes the
 * settings as the person who asked may on the Menu items sheet.
 */
export async function readOrderAheadForEmbeddedHarness(
  context: SessionToolContext,
): Promise<OrderAheadToolRead> {
  const { env, storage, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "order ahead",
  );
  await requireSessionExecution(execution, lease);
  const read = await readOrderAheadWithOrders(work.context);
  await requireSessionExecution(execution, lease);
  if (read === null) {
    throw new Error("order ahead unavailable");
  }
  const { merchantRevision, ...value } = read;
  await admitCommerceReadObservation(
    storage,
    lease,
    work.prepared,
    value,
    merchantRevision,
    "order ahead",
  );
  return value;
}

export async function setOrderAheadForEmbeddedHarness(
  context: SessionToolContext,
  patch: OrderAheadPatch,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { env, execution, lease, assignment } = context;
  const work = await prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "order",
    "order ahead",
    orderAheadChangeRole(patch) === "admin" ? "admin" : "operator",
  );
  const sink = {
    kind: "tool_effect" as const,
    destinationAuthority: lease.requestAuthority,
    capabilityId: CAPABILITY_KEYS.commerceOrderAheadManage,
    integrationAccountId: "platform",
    resourceScope: "order-ahead:cafe",
    approvalSatisfied: false,
  };
  return {
    kind: "staff_page",
    work,
    unavailable: "order ahead information-flow authority unavailable",
    effect: {
      sink,
      route: `/v1/control/organisations/${execution.scope.organisationId}/commerce/order-ahead`,
      operation: "order_ahead.set",
      body: patch,
      operationId,
      result: ({ revision, pausedUntil }) =>
        `The order-ahead settings are saved${revision === undefined ? "" : ` at revision ${String(revision)}`}.${
          typeof pausedUntil === "string"
            ? ` Order ahead is paused until ${pausedUntil}.`
            : ""
        } The order page offers the pickup times of these settings now. Call order_ahead_read to see them.`,
      run: async () => {
        const saved = await changeOrderAhead(work.context, patch, Date.now());
        if (!saved.ok) return stepRefused(orderAheadChangeRefusal(saved));
        const { revision, policy } = saved.settings;
        return stepDone({
          revision,
          // The shop's clock gives the end of a pause, not the call.
          ...(patch.pause === undefined
            ? {}
            : { pausedUntil: policy.pausedUntil }),
        });
      },
      // The order page reads the pickup times when a buyer opens it.
      settled: () => Promise.resolve(),
    },
  };
}

/** What the agent reads about a change that did not happen. */
function orderAheadChangeRefusal(
  changed: Extract<OrderAheadChangeResult, { ok: false }>,
): string {
  switch (changed.code) {
    case "commerce_unavailable":
      throw new Error("order ahead unavailable");
    case "order_ahead_invalid":
      return "The shop refused these settings. daysAhead is 0 to 14, slotMinutes is 5, 10, 15, 20, 30 or 60, slotCapacity is 1 to 500, and cutoff is a time such as 18:00. Nothing changed.";
    case "order_ahead_no_hours":
      return "The café menu has no serving hours, so the shop has no clock for a pause until midnight. Nothing changed. Tell the person to set the serving hours on the Menu items sheet, or turn order ahead off with state off.";
    case "order_ahead_changed":
    case "order_ahead_busy":
      return "Another person changed the order-ahead settings at the same time. Nothing changed. Call order_ahead_read before you try again.";
    default:
      return assertNever(changed.code);
  }
}
