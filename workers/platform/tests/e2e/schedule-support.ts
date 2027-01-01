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
  name: string;
  displayName: string;
  purpose: string;
  capabilityIds: readonly string[];
  instructionBody: string;
}>;

export async function agentOperator(
  organisationId: OrganisationId,
  person: Administrator,
  role: "admin" | "owner",
) {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  return async (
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
        role,
        origin: {
          kind: "control_session",
          controlSessionId: person.session.session.controlSessionId,
        },
      },
    });
    if (!done.ok) throw new Error(`${operationId}: ${JSON.stringify(done)}`);
  };
}

export async function installHourlySchedule(
  organisationId: OrganisationId,
  person: Administrator,
  schedule: AgentSchedule,
): Promise<Readonly<{ bindingId: string; installationId: string }>> {
  const { name, purpose } = schedule;
  const operate = await agentOperator(organisationId, person, "admin");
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
