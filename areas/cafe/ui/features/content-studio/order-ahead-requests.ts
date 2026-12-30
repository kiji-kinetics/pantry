import {
  parseCommercePickupAheadPolicyV1,
  type CommercePickupAheadPolicyV1,
} from "@kiji-kinetics/commerce-contracts/records/api-pickup-ahead";
import {
  controlRead,
  controlRefusal,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { requestOperation } from "@kiji-kinetics/control/portal/operation-client";
import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";

/** The Order ahead panel's calls to the Platform (Plan 104). */

export type OrderAheadPolicy = CommercePickupAheadPolicyV1;

export type OrderAheadSettings = Readonly<{
  revision: number;
  policy: OrderAheadPolicy;
  /** Null: the menu has no serving hours. */
  timeZone: string | null;
  paused: boolean;
}>;

/** The settings that an admin saves, or the pause that staff set and end. */
export type OrderAheadChange =
  | (Readonly<{ expectedRevision: number }> &
      Pick<
        OrderAheadPolicy,
        "state" | "daysAhead" | "slotMinutes" | "slotCapacity" | "cutoff"
      >)
  | Readonly<{ pause: "today" | "none" }>;

function orderAheadPath(organisationId: string): string {
  return controlPath(organisationId, "commerce/order-ahead");
}

function parseSettings(raw: unknown): OrderAheadSettings {
  const policy = isRecord(raw)
    ? parseCommercePickupAheadPolicyV1(raw.policy)
    : null;
  if (
    !isRecord(raw) ||
    policy === null ||
    !policy.ok ||
    !isNonNegativeInteger(raw.revision) ||
    (raw.timeZone !== null && typeof raw.timeZone !== "string") ||
    typeof raw.paused !== "boolean"
  )
    throw new Error("The order-ahead answer is not valid.");
  return {
    revision: raw.revision,
    policy: policy.value,
    timeZone: raw.timeZone,
    paused: raw.paused,
  };
}

export async function readOrderAheadSettings(
  organisationId: string,
  signal: AbortSignal,
): Promise<OrderAheadSettings> {
  return parseSettings(
    await controlRead(orderAheadPath(organisationId), signal),
  );
}

/**
 * Saves the settings through the operation `order_ahead.set`, or sets and
 * ends the pause of today through `order_ahead.pause` (FND-12). The panel
 * reads the settings again after each change.
 */
export async function changeOrderAheadSettings(
  organisationId: string,
  change: OrderAheadChange,
  idempotencyKey: string,
): Promise<void> {
  if ("pause" in change) {
    await requestOperation(
      organisationId,
      "order_ahead.pause",
      { paused: change.pause === "today" },
      idempotencyKey,
    );
    return;
  }
  await requestOperation(
    organisationId,
    "order_ahead.set",
    {
      state: change.state,
      daysAhead: change.daysAhead,
      slotMinutes: change.slotMinutes,
      // The operation names "no limit" and "never" with a value, because
      // null in its input is a field that does not change.
      slotCapacity: change.slotCapacity ?? 0,
      cutoff: change.cutoff ?? "none",
      expectedRevision: change.expectedRevision,
    },
    idempotencyKey,
  );
}

/**
 * A refused change. `code` is `forbidden` for a person without the role, else
 * the code of the Platform. `message` is the text that the answer gives for a
 * person, as the example shop does. Null: the change got no answer.
 */
export function orderAheadRefusal(
  error: unknown,
): Readonly<{ code: string | null; message: string | null }> | null {
  const refused = controlRefusal(error);
  if (refused === null) return null;
  const body = isRecord(refused.body) ? refused.body : {};
  return {
    code:
      refused.status === 403
        ? "forbidden"
        : typeof body.error === "string"
          ? body.error
          : null,
    message: typeof body.message === "string" ? body.message : null,
  };
}
