import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { ShopDiscount } from "@kiji-kinetics/control-api";

import { readShopDiscounts } from "../../shop-discounts";
import { prepareStaffPageWork, readShopSetting } from "./read-support";

/** The discounts for the Portal chat agent (Plan 190 phase 3). */
export async function readDiscountsForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ discounts: readonly ShopDiscount[] }>> {
  const work = await discountWork(context, "operator");
  return readShopSetting(context, work, "discounts", async () => {
    const discounts = await readShopDiscounts(work.context, Date.now());
    return discounts === null ? null : { discounts };
  });
}

function discountWork(
  { env, execution, lease, assignment }: SessionToolContext,
  role: "operator" | "admin",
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
