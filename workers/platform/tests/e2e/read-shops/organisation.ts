import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { runAgentOperation } from "@kiji-kinetics/conversation/data/agent-operation-runner";
import { isRecord } from "@kiji-kinetics/std";
import { requireOrganisationExecutionScope } from "../../organisation-execution-fixture";
import { enableCapability, mutationHeaders } from "../access-route-support";
import { type Member } from "../memory-support";
import { rowsOf } from "../read-journey-support";

export const SHIFT = CAPABILITY_KEYS.rosterSave;

export const INVITED = "kenta@example.test";

export const FIRST_INSTRUCTIONS = "Count the butter each morning.";

export const NEW_INSTRUCTIONS =
  "Count the butter and the flour each morning. Write what runs low.";

/** An agent that counts the stock each morning, as the Portal makes it. */
async function morningAgent(
  owner: Member,
  run: (command: Record<string, unknown>) => Promise<unknown>,
): Promise<Readonly<{ agentId: string }>> {
  const created = async (
    command: Record<string, unknown>,
    list: string,
    id: string,
  ): Promise<string> => {
    const answer = await run(command);
    const operations = isRecord(answer) ? answer.operations : null;
    const [row] = rowsOf(operations, list).filter(isRecord);
    const value = row?.[id];
    if (typeof value !== "string") throw new Error(`No ${id} in ${list}`);
    return value;
  };
  const areaId = await created(
    { kind: "create_area", name: "Stock", purpose: "Check the stock." },
    "areas",
    "areaId",
  );
  const skillId = await created(
    {
      kind: "create_skill",
      title: "Count the stock",
      markdownBody: "Count each shelf from left to right.",
      sensitivity: "ordinary",
    },
    "skills",
    "skillId",
  );
  const definition = {
    requestedCapabilities: [CAPABILITY_KEYS.integrationDiscoveryRead],
    skillRefs: [{ skillId, revision: 1 }],
  };
  const agentId = await created(
    {
      kind: "create_agent_definition",
      displayName: "Stock checker",
      role: "coordinator",
      purpose: "Check the stock before the bake.",
      instructions: FIRST_INSTRUCTIONS,
      ...definition,
    },
    "definitions",
    "agentDefinitionId",
  );
  await run({
    kind: "publish_agent_definition_revision",
    agentDefinitionId: agentId,
    expectedRevision: 1,
    instructions: NEW_INSTRUCTIONS,
    ...definition,
  });
  const installationId = await created(
    {
      kind: "install_agent",
      agentDefinitionId: agentId,
      definitionRevision: 2,
      areaId,
      responsibility: "Count the stock each morning.",
      scopeIds: [],
      policyRevision: 1,
      grantedCapabilities: definition.requestedCapabilities,
    },
    "installations",
    "installationId",
  );
  // The Portal asks for a published scope of Commerce, which this shop has not.
  const scheduled = await runAgentOperation({
    env,
    scope: await requireOrganisationExecutionScope(env, owner.organisationId),
    operationId: "schedule_stock_morning",
    operation: {
      kind: "configure_schedule_binding",
      areaId,
      installationId,
      scopeIds: [],
      spec: { cadence: "daily", timeOfDay: "05:00", timezone: "Asia/Tokyo" },
      enabled: true,
      instructionBody: "Count the butter and the flour.",
    },
    actor: {
      userId: owner.userId,
      personId: owner.personId,
      role: "owner",
      origin: {
        kind: "control_session",
        controlSessionId: owner.session.session.controlSessionId,
      },
    },
    now: Date.now(),
  });
  if (!scheduled.ok) throw new Error(JSON.stringify(scheduled.error));
  return { agentId };
}

/**
 * A person is invited, the AI budget has new limits, a shift needs its
 * permission, and an agent counts the stock each morning.
 */
export async function openOffice(
  owner: Member,
  limits: Readonly<{
    maxTokens: number;
    maxWallMs: number;
    maxToolCalls: number;
  }>,
): Promise<Readonly<{ agentId: string }>> {
  const { organisationId } = owner;
  const change = async (path: string, body: unknown): Promise<unknown> => {
    const response = await exports.default.fetch(
      `https://localhost/v1/control/organisations/${organisationId}${path}`,
      {
        method: "POST",
        headers: mutationHeaders(owner.session),
        body: JSON.stringify(body),
      },
    );
    const answer: unknown = await response.json();
    expect(response.ok, `${path}: ${JSON.stringify(answer)}`).toBe(true);
    return answer;
  };
  await enableCapability(organisationId, owner.session, SHIFT);
  await change("/invitations", { email: INVITED, role: "operator" });
  await change("/access-control/ai-budget", { expectedRevision: 1, limits });
  return morningAgent(owner, (command) => change("/operations", command));
}
