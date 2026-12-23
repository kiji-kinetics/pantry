import type {
  StaffPageChange,
  StaffPageToolReceipt,
} from "@kiji-kinetics/agent-tools/catalog/types";
import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import type {
  ShopDiscount,
  ShopDiscountDraft,
} from "@kiji-kinetics/control-api";
import { assertNever } from "@kiji-kinetics/std";
import {
  stepDone,
  stepRefused,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";

import {
  createShopDiscount,
  readShopDiscounts,
  turnOffShopDiscount,
  type ShopDiscountChange,
} from "../../shop-discounts";
import { prepareStaffPageWork, readShopSetting } from "./read-support";

/** The discounts for the Portal chat agent (Plan 190 phase 3). */
export async function readDiscountsForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ discounts: readonly ShopDiscount[] }>> {
  const work = await discountWork(context, "staff");
  return readShopSetting(context, work, "discounts", async () => {
    const discounts = await readShopDiscounts(work.context, Date.now());
    return discounts === null ? null : { discounts };
  });
}

export async function createDiscountForEmbeddedHarness(
  context: SessionToolContext,
  draft: ShopDiscountDraft,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const work = await discountWork(context, "admin");
  return discountEffect(context, work, operationId, {
    path: "",
    operation: "discount.create",
    body: draft,
    result: ({ discountId }) =>
      `The shop has the discount${discountId === undefined ? "" : ` ${String(discountId)}`}. ${
        draft.startsAt === null || Date.parse(draft.startsAt) <= Date.now()
          ? "It works now."
          : `It does not work yet: it starts at ${draft.startsAt}.`
      } Tell the person the code and the limits. Call discounts_read to see it.`,
    run: () =>
      createShopDiscount(
        work.context,
        draft,
        `agent_${operationId}`,
        Date.now(),
      ),
  });
}

export async function turnOffDiscountForEmbeddedHarness(
  context: SessionToolContext,
  discountId: string,
  operationId: string,
): Promise<ToolEffect<StaffPageToolReceipt>> {
  const work = await discountWork(context, "admin");
  return discountEffect(context, work, operationId, {
    path: `/${encodeURIComponent(discountId)}/off`,
    operation: "discount.turn_off",
    body: { discountId },
    result: () => "The discount is off. New checkouts do not get it.",
    run: () =>
      turnOffShopDiscount(work.context, discountId, `agent_${operationId}`),
  });
}

function discountWork(
  { env, execution, lease, assignment }: SessionToolContext,
  role: "staff" | "admin",
): Promise<StaffPageWork> {
  return prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "product",
    "discounts",
    role,
  );
}

function discountEffect(
  { execution, lease }: SessionToolContext,
  work: StaffPageWork,
  operationId: string,
  change: Readonly<{
    path: string;
    operation: string;
    body: unknown;
    result: (changed: StaffPageChange) => string;
    run: () => Promise<ShopDiscountChange>;
  }>,
): ToolEffect<StaffPageToolReceipt> {
  return {
    kind: "staff_page",
    work,
    unavailable: "discount information-flow authority unavailable",
    effect: {
      sink: {
        kind: "tool_effect" as const,
        destinationAuthority: lease.requestAuthority,
        capabilityId: CAPABILITY_KEYS.commerceDiscountManage,
        integrationAccountId: "platform",
        resourceScope: "discounts:shop",
        approvalSatisfied: false,
      },
      route: `/v1/control/organisations/${execution.scope.organisationId}/commerce/discounts${change.path}`,
      operation: change.operation,
      body: change.body,
      operationId,
      result: change.result,
      run: async () => {
        const changed = await change.run();
        return changed.ok
          ? stepDone({ discountId: changed.discountId })
          : stepRefused(discountRefusal(changed));
      },
      // A checkout reads the discounts when it quotes.
      settled: () => Promise.resolve(),
    },
  };
}

/** What the agent reads about a change that did not happen. */
function discountRefusal(
  changed: Extract<ShopDiscountChange, { ok: false }>,
): string {
  switch (changed.code) {
    case "commerce_unavailable":
      throw new Error("discounts unavailable");
    case "discount_code_taken":
      return "Another discount has this code, also if it is off. Nothing changed. Ask the person for another code.";
    case "discount_invalid":
      return "The shop refused this discount. Nothing changed. Check the products and the amounts.";
    case "discount_not_found":
      return "The shop has no discount with this id. Nothing changed. Call discounts_read for the ids.";
    case "discount_changed":
      return "Another person changed this discount at the same time. Nothing changed. Call discounts_read before you try again.";
    default:
      return assertNever(changed.code);
  }
}
