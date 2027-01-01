import { exports } from "cloudflare:workers";
import { expect } from "vitest";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { enableCapability, mutationHeaders } from "../access-route-support";
import { type Member } from "../memory-support";
import { agentOperator } from "../schedule-support";

export const SHIFT = CAPABILITY_KEYS.rosterSave;

export const INVITED = "kenta@example.test";

export const FIRST_INSTRUCTIONS = "Count the butter each morning.";

export const NEW_INSTRUCTIONS =
  "Count the butter and the flour each morning. Write what runs low.";

async function morningAgent(
  owner: Member,
): Promise<Readonly<{ agentId: string }>> {
  const run = await agentOperator(owner.organisationId, owner, "owner");
  const agentId = "agent_stock_checker";
  const installationId = "installation_stock_checker";
  const definition = {
    requestedCapabilities: [CAPABILITY_KEYS.integrationDiscoveryRead],
    skillRefs: [{ skillId: "skill_stock_count", revision: 1 }],
  };
  await run("area_stock", {
    kind: "create_area",
    name: "Stock",
    purpose: "Check the stock.",
  });
  await run("skill_stock_count", {
    kind: "create_skill",
    title: "Count the stock",
    markdownBody: "Count each shelf from left to right.",
    sensitivity: "ordinary",
  });
  await run(agentId, {
    kind: "create_agent_definition",
    displayName: "Stock checker",
    role: "coordinator",
    purpose: "Check the stock before the bake.",
    instructions: FIRST_INSTRUCTIONS,
    ...definition,
  });
  await run("agent_stock_checker_two", {
    kind: "publish_agent_definition_revision",
    agentDefinitionId: agentId,
    expectedRevision: 1,
    instructions: NEW_INSTRUCTIONS,
    ...definition,
  });
  await run(installationId, {
    kind: "install_agent",
    agentDefinitionId: agentId,
    definitionRevision: 2,
    areaId: "area_stock",
    responsibility: "Count the stock each morning.",
    scopeIds: [],
    policyRevision: 1,
    grantedCapabilities: definition.requestedCapabilities,
  });
  await run("schedule_stock_morning", {
    kind: "configure_schedule_binding",
    areaId: "area_stock",
    installationId,
    scopeIds: [],
    spec: { cadence: "daily", timeOfDay: "05:00", timezone: "Asia/Tokyo" },
    enabled: true,
    instructionBody: "Count the butter and the flour.",
  });
  return { agentId };
}

export async function openOffice(
  owner: Member,
  limits: Readonly<{
    maxTokens: number;
    maxWallMs: number;
    maxToolCalls: number;
  }>,
): Promise<Readonly<{ agentId: string }>> {
  const { organisationId } = owner;
  const change = async (path: string, body: unknown): Promise<void> => {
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
  };
  await enableCapability(organisationId, owner.session, SHIFT);
  await change("/invitations", { email: INVITED, role: "operator" });
  await change("/access-control/ai-budget", { expectedRevision: 1, limits });
  return morningAgent(owner);
}
