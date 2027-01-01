import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { submitAgentConfigurationProposal } from "@kiji-kinetics/agent/data/agent-operations/proposals";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { isRecord } from "@kiji-kinetics/std";

import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { writeArtifact } from "./bake-support";
import { toolValue } from "./books-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import {
  agentKnowsTheEnd,
  answerOnlyCard,
  decideOperation,
  grantToRoles,
  openDemoShop,
  operate,
  saveShopWeek,
  undoOperation,
  waitingOperations,
} from "./operation-support";
import { allowWithPasskey } from "./passkey-support";
import {
  installScriptedModel,
  lastScriptedOutput,
  scriptedChat,
} from "./scripted-agent-support";

const READ_SALES = CAPABILITY_KEYS.commerceEntityPlaneContext;
const PROPOSE = CAPABILITY_KEYS.commerceActionPropose;
const FIRST_TEXT = "Count the butter each morning.";
const BETTER_TEXT = "Count the butter and the flour each morning.";
const SUGGESTED_TEXT = "Count the butter, the flour and the eggs.";

it(
  "lets an agent set up another agent by name for the person who asked, keeps each new permission behind a new sign-in, and gives the page the same steps",
  { timeout: 300_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const { author: owner, reviewer: admin, organisationId } = fixture;
    const baker = await joinMember(organisationId, "agents-baker", "operator");
    await grantToRoles(owner, [
      CAPABILITY_KEYS.organisationAgentManage,
      CAPABILITY_KEYS.portalPagesRead,
    ]);
    await openDemoShop(owner, "merchant_agent_operations");

    const shopAgents = async () => {
      const read = await send(
        `${controlBase(organisationId)}/operations`,
        owner.session,
        "GET",
      );
      const shop = isRecord(read.body) ? read.body.operations : null;
      if (!isRecord(shop)) throw new Error(JSON.stringify(read.body));
      const rows = (name: string) => {
        const list = shop[name];
        return Array.isArray(list) ? list.filter(isRecord) : [];
      };
      return {
        areas: rows("areas"),
        definitions: rows("definitions"),
        installations: rows("installations"),
        schedules: rows("scheduleBindings"),
        proposals: rows("configurationProposals"),
      };
    };
    const press = async (
      person: Member,
      operation: string,
      input: unknown,
      status = 200,
    ) => {
      const pressed = await operate(fixture, person, operation, input);
      expect(pressed.status, JSON.stringify(pressed.body)).toBe(status);
      return isRecord(pressed.body) ? pressed.body : {};
    };

    const purchasing = {
      name: "Purchasing",
      purpose: "Keep the shelves of the bakery full.",
    };
    await press(baker, "agent_area.create", purchasing, 404);
    const made = await press(admin, "agent_area.create", purchasing);
    expect(made.outcome).toMatchObject({ changed: true });
    expect(
      (await press(admin, "agent_area.create", purchasing)).outcome,
    ).toEqual({
      ...(isRecord(made.outcome) ? made.outcome : {}),
      changed: false,
    });
    expect(
      await press(
        admin,
        "agent_area.create",
        { ...purchasing, purpose: "Another purpose." },
        409,
      ),
    ).toMatchObject({ error: "name_taken" });
    expect((await shopAgents()).areas).toHaveLength(1);

    const model = installScriptedModel({
      RUNTHECOUNT: {
        tool: "tool_search",
        args: { query: "inventory_read", limit: 1 },
        ask: [],
      },
      NEWAGENT: {
        tool: "agent_create",
        args: {
          name: "Stock watcher",
          role: "coordinator",
          purpose: "Watch the stock of the bakery.",
          instructions: FIRST_TEXT,
          permissions: [READ_SALES],
        },
        ask: [],
      },
      STARTPLAIN: {
        tool: "agent_start",
        args: { agent: "stock watcher", area: "purchasing" },
        ask: [],
      },
      STARTWITH: {
        tool: "agent_start_with_permissions",
        args: { agent: "stock watcher", area: "purchasing" },
        ask: [],
      },
      EACHMORNING: {
        tool: "agent_schedule_set",
        args: {
          agent: "Stock watcher",
          every: "day",
          time: "07:00",
          on: true,
          task: "Count the butter before the bake.",
        },
        ask: [],
      },
      LOOKAT: { tool: "agents_read", args: {}, ask: [] },
      DROPIT: {
        tool: "agent_proposal_dismiss",
        args: { proposalId: "proposal_eggs_again" },
        ask: [],
      },
    });
    const agentSays = (word: string) =>
      toolValue(lastScriptedOutput(model, word));

    const creation = await scriptedChat(fixture, admin, "NEWAGENT");
    expect(agentSays("NEWAGENT")).toMatchObject({
      kind: "operation_staged",
      operation: "agent.create",
    });
    expect(await waitingOperations(fixture, owner)).toEqual([]);
    expect((await shopAgents()).definitions).toEqual([]);
    const { card: newAgent } = await answerOnlyCard(fixture, admin, "allow");
    expect(newAgent).toMatchObject({
      operation: "agent.create",
      level: 3,
      facts: expect.arrayContaining([
        expect.objectContaining({ after: "Stock watcher", written: true }),
        expect.objectContaining({
          label: {
            en: "Permission that it asks for",
            ja: "このエージェントが求める権限",
          },
        }),
      ]),
    });
    await agentKnowsTheEnd(admin, creation);
    const [described] = (await shopAgents()).definitions;
    expect(described).toMatchObject({ displayName: "Stock watcher" });
    const agentId = String(described?.agentDefinitionId);

    await scriptedChat(fixture, admin, "STARTPLAIN");
    const refusal = lastScriptedOutput(model, "STARTPLAIN");
    expect(refusal).toContain("agent_start_with_permissions");
    expect(refusal.split("Nothing changed.")).toHaveLength(2);
    expect(await waitingOperations(fixture, admin)).toEqual([]);

    const start = await scriptedChat(fixture, admin, "STARTWITH");
    const [grant] = await waitingOperations(fixture, admin);
    if (grant === undefined) throw new Error("No card for the start");
    expect(grant).toMatchObject({
      operation: "agent.start_with_permissions",
      level: 4,
    });
    const permission = grant.facts.find(
      ({ label }) => label.en === "New permission",
    );
    expect(permission).toMatchObject({
      before: null,
      after: { en: expect.any(String), ja: expect.any(String) },
    });
    expect(JSON.stringify(permission)).not.toContain(READ_SALES);
    expect((await decideOperation(fixture, admin, grant, "allow")).status).toBe(
      401,
    );
    expect((await shopAgents()).installations).toEqual([]);
    const started = await allowWithPasskey(organisationId, admin, grant);
    expect(started.status, JSON.stringify(started.body)).toBe(200);
    await agentKnowsTheEnd(admin, start);
    const atWork = (await shopAgents()).installations;
    expect(atWork).toMatchObject([
      { definitionRevision: 1, grantedCapabilities: [READ_SALES] },
    ]);

    await scriptedChat(fixture, admin, "EACHMORNING");
    expect(lastScriptedOutput(model, "EACHMORNING")).toContain("timeZone");
    await saveShopWeek(owner, new Date().toISOString().slice(0, 10), 8);
    await scriptedChat(fixture, admin, "EACHMORNING");
    expect(lastScriptedOutput(model, "EACHMORNING")).toContain(
      "agent_area_scope_add",
    );
    await press(admin, "agent_area.scope_add", {
      area: "Purchasing",
      records: "record_type",
      recordsId: "inventory_item",
    });
    const schedule = await scriptedChat(fixture, admin, "EACHMORNING");
    const { card: morning } = await answerOnlyCard(fixture, admin, "allow");
    expect(morning).toMatchObject({
      operation: "agent_schedule.set",
      level: 2,
      facts: expect.arrayContaining([
        expect.objectContaining({
          after: {
            en: "Every day at 07:00 (Asia/Tokyo)",
            ja: "毎日 07:00（Asia/Tokyo）",
          },
        }),
      ]),
    });
    await agentKnowsTheEnd(admin, schedule);
    expect((await shopAgents()).schedules).toMatchObject([
      { enabled: true, instructionBody: "Count the butter before the bake." },
    ]);

    const daily = { agent: "Stock watcher", every: "day", time: "07:00" };
    expect(
      (await press(admin, "agent_schedule.set", { ...daily, on: true }))
        .outcome,
    ).toMatchObject({ changed: false });
    const undone = await undoOperation(fixture, admin, morning);
    expect(undone.status, JSON.stringify(undone.body)).toBe(200);
    expect((await shopAgents()).schedules).toMatchObject([{ enabled: false }]);

    expect(
      (
        await press(admin, "agent.change", {
          agent: agentId,
          instructions: BETTER_TEXT,
          version: 1,
        })
      ).outcome,
    ).toMatchObject({ version: 2, changed: true });
    expect(
      await press(
        owner,
        "agent.change",
        { agent: agentId, instructions: SUGGESTED_TEXT, version: 1 },
        409,
      ),
    ).toMatchObject({ error: "version_changed" });
    expect(
      await press(
        admin,
        "agent.change",
        { agent: agentId, permissions: [READ_SALES, PROPOSE] },
        409,
      ),
    ).toMatchObject({ error: "permission_is_new" });
    expect(
      (await press(admin, "agent.version_use", { agent: agentId })).outcome,
    ).toMatchObject({ version: 2, before: 1, changed: true });

    const wider = await press(
      admin,
      "agent.permissions_set",
      { agent: agentId, permissions: [READ_SALES, PROPOSE] },
      202,
    );
    expect(wider).toMatchObject({ decision: { level: 4, needsSignIn: true } });
    const [wanted] = await waitingOperations(fixture, admin);
    if (wanted === undefined) throw new Error("No card for the permissions");
    const allowed = await allowWithPasskey(organisationId, admin, wanted);
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
    expect(allowed.body).toMatchObject({ outcome: { version: 3 } });
    expect(
      await press(admin, "agent.version_use", { agent: agentId }, 409),
    ).toMatchObject({ error: "permission_is_new" });
    expect((await shopAgents()).installations).toMatchObject([
      { definitionRevision: 2, grantedCapabilities: [READ_SALES] },
    ]);

    const skill = { title: "Count the shelf", text: "Count from the left." };
    expect(
      (await press(admin, "agent_skill.create", { ...skill, sensitive: true }))
        .outcome,
    ).toMatchObject({ version: 1, changed: true });
    await press(admin, "agent_skill.attach", {
      area: "Purchasing",
      skill: skill.title,
    });
    const limited = await press(admin, "agent.budget_set", {
      agent: agentId,
      tokens: 30_000,
    });
    expect(limited.outcome).toMatchObject({ before: null, tokens: 30_000 });

    const scope = await requireOrganisationExecutionScope(env, organisationId);
    const installationId = String(atWork[0]?.installationId);
    for (const proposalId of ["proposal_eggs", "proposal_eggs_again"]) {
      const suggested = await submitAgentConfigurationProposal(
        scope.database,
        organisationId,
        {
          proposalId,
          installationId,
          targetKind: "agent_instructions",
          targetId: agentId,
          expectedRevision: 3,
          proposedBody: SUGGESTED_TEXT,
          rationale: "The eggs ran out on two days.",
          now: Date.now(),
        },
      );
      if (!suggested.ok) throw new Error(JSON.stringify(suggested.error));
    }
    expect(
      (
        await press(admin, "agent_proposal.accept", {
          proposalId: "proposal_eggs",
        })
      ).outcome,
    ).toMatchObject({ version: 4 });
    const dropped = await scriptedChat(fixture, admin, "DROPIT");
    await answerOnlyCard(fixture, admin, "allow");
    await agentKnowsTheEnd(admin, dropped);
    expect(
      await press(
        admin,
        "agent_proposal.accept",
        { proposalId: "proposal_eggs_again" },
        409,
      ),
    ).toMatchObject({ error: "proposal_decided" });
    expect(
      (await shopAgents()).proposals.map(({ status }) => status).sort(),
    ).toEqual(["accepted", "dismissed"]);

    await scriptedChat(fixture, admin, "LOOKAT");
    const seen = agentSays("LOOKAT");
    expect(seen).toMatchObject({
      agents: [
        {
          agentId,
          name: "Stock watcher",
          state: "working",
          schedules: {
            list: [{ every: "day", time: "07:00", on: false, lastStart: null }],
          },
        },
      ],
      areas: {
        list: [
          {
            name: "Purchasing",
            records: {
              list: [{ kind: "record_type", recordsId: "inventory_item" }],
            },
            skills: { list: [{ title: skill.title }] },
          },
        ],
      },
      skills: { list: [{ title: skill.title, sensitive: true }] },
    });

    await press(
      baker,
      "agent.run_now",
      { agent: agentId, task: "RUNTHECOUNT now." },
      404,
    );
    const run = await press(admin, "agent.run_now", {
      agent: agentId,
      task: "RUNTHECOUNT now.",
    });
    expect(run.outcome).toMatchObject({
      installationId,
      caseId: expect.any(String),
    });
    expect(lastScriptedOutput(model, "RUNTHECOUNT")).toContain(
      "inventory_read",
    );

    const old = await send(
      `${controlBase(organisationId)}/operations`,
      admin.session,
      "POST",
      {
        kind: "configure_installation_governance",
        installationId,
        maxSessionBudgetTokens: 900_000,
      },
    );
    expect(old).toMatchObject({
      status: 422,
      body: { error: "agent_operation_invalid" },
    });

    await writeArtifact("operations/agent-operations.json", {
      newAgent,
      grant,
      started: started.body,
      morning,
      undone: undone.body,
      permissions: allowed.body,
      seen,
      run,
      end: await shopAgents(),
    });
  },
);
