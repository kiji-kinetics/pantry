import {
  configuredOrganisationDatabases,
  OrganisationExecutionScope,
  type OrganisationPlacementBindings,
} from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { Queue } from "@cloudflare/workers-types";

import {
  claimScheduleDispatchWindow,
  listEnabledScheduleBindings,
} from "../data/agent-operations/schedule-dispatch";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import {
  createAgentScheduleDispatchQueueMessage,
  type AgentScheduleDispatchQueueMessage,
} from "./queue-messages";
import {
  sendTraced,
  type TraceLinkEnv,
  traceWarn,
} from "@kiji-kinetics/kernel/observability";
import { computeScheduleWindowKey } from "./window";

type ScheduleDispatchOutcome = {
  readonly dispatched: number;
  readonly skipped: number;
  readonly failed: number;
};

export async function runScheduleDispatch(
  input: Readonly<{
    env: OrganisationPlacementBindings & TraceLinkEnv;
    queue: Queue<AgentScheduleDispatchQueueMessage>;
    now: number;
  }>,
): Promise<ScheduleDispatchOutcome> {
  let dispatched = 0;
  let skipped = 0;
  let failed = 0;
  for (const database of configuredOrganisationDatabases(input.env)) {
    const bindings = await listEnabledScheduleBindings(database);
    for (const binding of bindings) {
      try {
        const execution = await OrganisationExecutionScope.resolve(
          input.env,
          binding.organisationId,
        );
        if (!execution.ok) throw new Error(execution.error.code);
        if (execution.value.database !== database) continue;
        const windowKey = computeScheduleWindowKey(binding.spec, input.now);
        if (binding.lastDispatchedWindow === windowKey) {
          skipped += 1;
          continue;
        }
        const claimed = await claimScheduleDispatchWindow(
          execution.value,
          binding.bindingId,
          windowKey,
        );
        if (!claimed) {
          skipped += 1;
          continue;
        }
        await sendTraced(
          input.env,
          input.queue,
          createAgentScheduleDispatchQueueMessage({
            requestId: newRequestId(),
            receivedAt: input.now,
            organisationId: binding.organisationId,
            bindingId: binding.bindingId,
            windowKey,
          }),
        );
        dispatched += 1;
      } catch (error) {
        failed += 1;
        traceWarn("schedule_dispatch.binding_failed", {
          requestId: newRequestId(),
          organisationId: binding.organisationId,
          bindingId: binding.bindingId,
          reason: error instanceof Error ? error.message : "unknown",
        });
      }
    }
  }
  return { dispatched, skipped, failed };
}
