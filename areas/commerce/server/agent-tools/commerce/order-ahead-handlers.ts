import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import type { SessionToolContext } from "@kiji-kinetics/agent/agent-tools/context";
import {
  readOrderAheadWithOrders,
  type OrderAheadToolRead,
} from "@kiji-kinetics/area-cafe-contract/server/order-ahead-commands";

import {
  admitCommerceReadObservation,
  prepareStaffPageWork,
} from "./read-support";

/**
 * Order ahead for the Portal chat agent (Plan 104). The agent reads the
 * settings and the orders that wait for a chosen time.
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
