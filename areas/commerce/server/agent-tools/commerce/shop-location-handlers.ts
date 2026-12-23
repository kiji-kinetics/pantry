import type { StaffPageToolReceipt } from "@kiji-kinetics/agent-tools/catalog/types";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type { ShopLocation } from "@kiji-kinetics/commerce-client";
import { assertNever } from "@kiji-kinetics/std";
import {
  stepDone,
  stepRefused,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";

import {
  changeShopLocation,
  readShopLocationSetting,
  type ShopLocationChange,
  type ShopLocationPatch,
} from "../../shop-location";
import { prepareStaffPageWork, readShopSetting } from "./read-support";

/** The location of the shop for the Portal chat agent (Plan 170 phase 4). */
export async function readShopLocationForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ location: ShopLocation | null }>> {
  const work = await locationWork(context, "viewer");
  return readShopSetting(context, work, "shop location", async () => {
    const setting = await readShopLocationSetting(work.context);
    return setting === null ? null : { location: setting.location };
  });
}

export async function changeShopLocationForEmbeddedHarness(
  context: SessionToolContext,
  patch: ShopLocationPatch,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const { execution, lease } = context;
  const work = await locationWork(context, "admin");
  return {
    kind: "staff_page",
    work,
    unavailable: "shop location information-flow authority unavailable",
    effect: {
      sink: {
        kind: "tool_effect" as const,
        destinationAuthority: lease.requestAuthority,
        capabilityId: CAPABILITY_KEYS.commerceShopLocationManage,
        integrationAccountId: "platform",
        resourceScope: "shop-location:shop",
        approvalSatisfied: false,
      },
      route: `/v1/control/organisations/${execution.scope.organisationId}/commerce/shop-location`,
      operation: "shop_location.set",
      body: patch,
      operationId,
      result: () =>
        patch.kind === "remove"
          ? "The shop has no location now. The order page of a pickup order shows no address and no map."
          : "The location is saved. The order page of a pickup order shows it now. Ask the person to check the pin with Check on Google Maps on the Hours & roster page.",
      run: async () => {
        const saved = await changeShopLocation(work.context, patch);
        return saved.ok
          ? stepDone({
              revision: saved.setting.revision,
              hasLocation: saved.setting.location !== null,
            })
          : stepRefused(locationRefusal(saved));
      },
      // The order page reads the location when a buyer opens it.
      settled: () => Promise.resolve(),
    },
  };
}

/** Buyers read the location with the catalog, so the product read admits it. */
function locationWork(
  { env, execution, lease, assignment }: SessionToolContext,
  role: "viewer" | "admin",
): Promise<StaffPageWork> {
  return prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "product",
    "shop location",
    role,
  );
}

/** What the agent reads about a change that did not happen. */
function locationRefusal(
  changed: Extract<ShopLocationChange, { ok: false }>,
): string {
  switch (changed.code) {
    case "commerce_unavailable":
      throw new Error("shop location unavailable");
    case "shop_location_no_address":
      return "The shop has no address yet, and a position needs one. Nothing changed. Ask the person for the address.";
    case "shop_location_invalid":
      return `The shop refused this location: ${changed.field} is wrong. Nothing changed.`;
    case "shop_location_changed":
      return "Another person changed the location at the same time. Nothing changed. Call shop_location_read before you try again.";
    default:
      return assertNever(changed);
  }
}
