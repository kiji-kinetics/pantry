import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";
import type { ShopLocation } from "@kiji-kinetics/commerce-client";

import { readShopLocationSetting } from "../../shop-location";
import { prepareStaffPageWork, readShopSetting } from "./read-support";

/** The location of the shop for the Portal chat agent (Plan 170 phase 4). */
export async function readShopLocationForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ location: ShopLocation | null }>> {
  const work = await locationWork(context);
  return readShopSetting(context, work, "shop location", async () => {
    const setting = await readShopLocationSetting(work.context);
    return setting === null ? null : { location: setting.location };
  });
}

/** Buyers read the location with the catalog, so the product read admits it. */
function locationWork({
  env,
  execution,
  lease,
  assignment,
}: SessionToolContext): Promise<StaffPageWork> {
  return prepareStaffPageWork(
    env,
    execution,
    lease,
    assignment,
    "product",
    "shop location",
    "viewer",
  );
}
