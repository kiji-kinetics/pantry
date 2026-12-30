import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import type { StaffPageWork } from "@kiji-kinetics/area-commerce-contract/server/tool-reads";

import {
  readShopDeliverySchedule,
  type ShopDeliverySchedule,
} from "../../delivery-schedule";
import { prepareStaffPageWork, readShopSetting } from "./read-support";

/** The delivery schedule for the Portal chat agent (Plan 190 phase 1). */
export async function readDeliveryScheduleForEmbeddedHarness(
  context: SessionToolContext,
): Promise<Readonly<{ schedule: ShopDeliverySchedule | null }>> {
  const work = await scheduleWork(context);
  return readShopSetting(context, work, "delivery schedule", async () => {
    const schedule = await readShopDeliverySchedule(work.context);
    if (schedule === null) return null;
    return { schedule: schedule === "none" ? null : schedule };
  });
}

function scheduleWork({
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
    "order",
    "delivery schedule",
    "operator",
  );
}
