// The parts that the journeys of a schedule share: an agent with an hourly
// schedule, as the Agents page and the Access page make them, and one run of
// the hour that is due.
import { env } from "cloudflare:workers";
import { expect } from "vitest";
import type { UserId } from "@kiji-kinetics/control-api";
import type { AgentOperationInput } from "@kiji-kinetics/agent/data/agent-operations";
import { runScheduleDispatch } from "@kiji-kinetics/agent/schedules/dispatch";
import { CONTEXT_CASE_READ_CAPABILITY } from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import { runAgentOperation } from "@kiji-kinetics/conversation/data/agent-operation-runner";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { IngressQueueMessage } from "@kiji-kinetics/surface-webhooks/server/ingress-queue";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import gateway from "../../src/integration-gateway";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { createRequiredGrant } from "./slack-journey-support";

const HOUR = 3_600_000;

type Administrator = Readonly<{
  userId: UserId;
  personId: string;
  session: IssuedControlSession;
}>;

type AgentSchedule = Readonly<{
  /** Its records are `agent_<name>`, `installation_<name>` and so on. */
  name: string;
  displayName: string;
  purpose: string;
  /** What the owner allows the schedule to use, besides its own Case. */
  capabilityIds: readonly string[];
  /** Its first line is the title of each run. */
  instructionBody: string;
}>;

/**
 * An agent whose hourly schedule was set up two hours ago, so the window of
 * this hour is due. The schedule holds its own grants: no person is behind it.
 */
export async function installHourlySchedule(
  organisationId: OrganisationId,
  person: Administrator,
  schedule: AgentSchedule,
): Promise<Readonly<{ bindingId: string; installationId: string }>> {
  const { name, purpose } = schedule;
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const operate = async (
    operationId: string,
    operation: AgentOperationInput,
    now: number = Date.now(),
  ): Promise<void> => {
    const done = await runAgentOperation({
      env,
      scope,
      operation,
      operationId,
      now,
      actor: {
        userId: person.userId,
        personId: person.personId,
        role: "admin",
        origin: {
          kind: "control_session",
          controlSessionId: person.session.session.controlSessionId,
        },
      },
    });
    if (!done.ok) throw new Error(`${operationId}: ${JSON.stringify(done)}`);
  };
  const bindingId = `schedule_${name}`;
  const installationId = `installation_${name}`;
  await operate(`area_${name}`, {
    kind: "create_area",
    name: schedule.displayName,
    purpose,
  });
  await operate(`agent_${name}`, {
    kind: "create_agent_definition",
    displayName: schedule.displayName,
    role: "coordinator",
    purpose,
    instructions: purpose,
    requestedCapabilities: [...schedule.capabilityIds],
    skillRefs: [],
  });
  await operate(installationId, {
    kind: "install_agent",
    agentDefinitionId: `agent_${name}`,
    definitionRevision: 1,
    areaId: `area_${name}`,
    responsibility: purpose,
    scopeIds: [],
    policyRevision: 1,
    grantedCapabilities: [...schedule.capabilityIds],
  });
  await operate(`governance_${name}`, {
    kind: "configure_installation_governance",
    installationId,
    maxSessionBudgetTokens: 25_000,
  });
  await operate(
    bindingId,
    {
      kind: "configure_schedule_binding",
      areaId: `area_${name}`,
      installationId,
      scopeIds: [],
      spec: { cadence: "hourly", minuteOfHour: 0 },
      enabled: true,
      instructionBody: schedule.instructionBody,
    },
    Date.now() - 2 * HOUR,
  );
  for (const [index, capabilityId] of [
    CONTEXT_CASE_READ_CAPABILITY,
    ...schedule.capabilityIds,
  ].entries())
    await createRequiredGrant({
      organisationId,
      grantId: `grant_${name}_${String(index)}`,
      subject: {
        kind: "workflow",
        workflowKind: "cue_subscription",
        workflowId: bindingId,
        workflowRevision: 1,
      },
      target: {
        kind: "platform_capability",
        capabilityId,
        capabilityVersion: 1,
      },
      now: Date.now(),
    });
  return { bindingId, installationId };
}

/**
 * The hour comes: the dispatcher sends one queue message, and the Worker
 * turns it into a Case that the agent works on.
 */
export async function runDueSchedule(): Promise<void> {
  const queued: IngressQueueMessage[] = [];
  const dispatched = await runScheduleDispatch({
    env,
    queue: {
      send: async (message: IngressQueueMessage) => {
        queued.push(message);
      },
      sendBatch: async () => {
        throw new Error("unused");
      },
    } as unknown as Queue<IngressQueueMessage>,
    now: Date.now(),
  });
  expect(dispatched.dispatched).toBe(1);
  expect(queued).toHaveLength(1);
  await deliver(queued[0]);
}

/** Delivers one queue message to the Worker, as the queue would. */
async function deliver(body: unknown): Promise<void> {
  let retried = false;
  const message: Message<unknown> = {
    id: "schedule-queue",
    timestamp: new Date(),
    attempts: 1,
    body,
    ack: () => undefined,
    retry: () => {
      retried = true;
    },
  };
  await gateway.queue(
    {
      queue: "pantry-events",
      metadata: { metrics: { backlogCount: 1, backlogBytes: 0 } },
      messages: [message],
      ackAll: () => undefined,
      retryAll: () => {
        retried = true;
      },
    } as unknown as MessageBatch<unknown>,
    env,
  );
  expect(retried).toBe(false);
}
