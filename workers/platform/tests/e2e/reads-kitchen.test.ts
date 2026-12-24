// What an agent reads of the kitchen (FND-12). A baker saves a trial shift in
// two versions, publishes a latte, gets a proposal for it, and checks a robot
// two times: one check ends, and one is lost. The agent answers from the
// records that the pages show, and no question changes one of them.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { prepareWorkflowProposal } from "@kiji-kinetics/area-kitchen/server/bakery/workflow-proposals";
import { createOperatorConfigurationDraft } from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import type { WorkflowChange } from "@kiji-kinetics/bakery-workflow/changes";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { SimulationCostProjection } from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";

import { controlBase, send } from "./device-fleet-support";
import { installMemoryFixture, type Member } from "./memory-support";
import { organisationDatabase } from "./organisation-database";
import {
  openReadShop,
  ReadAgent,
  readOnPage,
  rowsOf,
} from "./read-journey-support";
import {
  LAYOUT,
  SCENARIO,
  LATTE,
  DONE_JOB,
  LOST_JOB,
  SEGMENT,
  CHECKPOINT,
  saveFloor,
  saveScenario,
  publishLatte,
  runRobotChecks,
} from "./read-shops/kitchen";
const REASON = "The cup is cold when the drink is poured.";

it(
  "answers from a trial shift, a proposed recipe and a robot check, and changes none of them",
  { timeout: 240_000 },
  async (): Promise<void> => {
    const fixture = await installMemoryFixture();
    const {
      author: owner,
      reviewer: admin,
      viewer,
      outsider,
      organisationId,
    } = fixture;
    const layoutDigest = await saveFloor(owner);
    await saveScenario(owner, layoutDigest, null, {
      product: "Cardamom bun",
      staff: ["Aki"],
    });

    // 1. A shop with no commerce has no prices: the costs say so. 24 buns with
    //    10% waste are 2 buns, at the default cost of ¥140.
    const noPrices = await readOnPage(viewer, "kitchen_scenario_costs.read", {
      scenarioId: SCENARIO,
    });
    expect(noPrices.body).toMatchObject({
      view: { prices: "none", waste: { pieces: 2, costMinor: 280 } },
    });

    // The shop opens. The second version makes a product of its menu, with
    // two people.
    await openReadShop(owner);
    const product = await dearestProduct(owner);
    await saveScenario(owner, layoutDigest, 1, {
      product: product.title,
      staff: ["Aki", "Ren"],
    });

    const agent = new ReadAgent();
    agent.listen();

    // 2. The list, then what changed between the versions.
    const list = await agent.ask(fixture, admin, {
      question: "シミュレーターに保存したシナリオはどれですか？",
      tool: "kitchen_scenarios_read",
    });
    expect(list.found.slice(0, 3)).toContain("kitchen_scenarios_read");
    expect(list.answer).toMatchObject({
      scenarios: [
        {
          scenarioId: SCENARIO,
          title: "Bun morning",
          layoutId: LAYOUT,
          demand: "manual",
          version: 2,
        },
      ],
      more: false,
    });
    const scenario = await agent.ask(fixture, admin, {
      question: "Who works in our saved bun scenario, and what did we change?",
      tool: "kitchen_scenario_read",
      input: { scenarioId: SCENARIO },
    });
    expect(scenario.found.slice(0, 3)).toContain("kitchen_scenario_read");
    expect(scenario.answer).toMatchObject({
      version: 2,
      note: "Try the second oven later.",
      startMinute: 360,
      lengthMinutes: 480,
      staff: {
        items: [
          { name: "Aki", startMinute: 360, endMinute: 840 },
          { name: "Ren", startMinute: 360, endMinute: 840 },
        ],
      },
      products: {
        items: [
          {
            name: product.title,
            batches: 2,
            piecesPerBatch: 12,
            steps: 2,
            minutes: 40,
          },
        ],
      },
      versions: {
        items: [
          { version: 2, staff: 2, products: 1, steps: 2 },
          { version: 1, staff: 1, products: 1, steps: 2 },
        ],
        more: false,
      },
    });

    // 3. The costs are the costs of the page, with the price of the menu.
    const costs = await agent.ask(fixture, admin, {
      question: "このシナリオだと人件費と電気代はいくらになりますか？",
      tool: "kitchen_scenario_costs_read",
      input: { scenarioId: SCENARIO },
    });
    expect(costs.found.slice(0, 3)).toContain("kitchen_scenario_costs_read");
    const projection = await costsOnPage(owner);
    expect(costs.answer).toMatchObject({
      currency: "JPY",
      prices: "shop",
      totalMinor: projection.totalSimulatedImpactMinor,
      staff: { handsOnMinutes: 20, costMinor: projection.totalLaborCostMinor },
      energy: { kwh: 4.45, costMinor: Math.round(4.45 * 32) },
      waste: { pieces: 2, costMinor: 2 * Math.round(product.price * 0.4) },
      products: { items: [{ name: product.title, pieces: 24 }] },
      equipment: {
        items: [
          { name: "Mixer", activeMinutes: 20 },
          { name: "Deck oven", activeMinutes: 60 },
        ],
      },
    });

    // 4. The published steps, and the change that waits for the administrator.
    const digest = await publishLatte(owner);
    const proposalId = await proposeWarmCup(admin, digest);
    const steps = await agent.ask(fixture, admin, {
      question: "Which machine does the latte need, and how long is each step?",
      tool: "recipe_steps_read",
      input: { workflowId: LATTE },
    });
    expect(steps.found.slice(0, 3)).toContain("recipe_steps_read");
    expect(steps.answer).toMatchObject({ title: "Latte", version: 1 });
    expect(steps.text).not.toContain("Warm the cup");
    const published = stepsIn(steps.answer);
    const pour = published.find(({ key }) => key === "pour-latte");
    expect(pour).toMatchObject({ workflow: "latte-order" });
    expect(published.some(({ equipment }) => rows(equipment) > 0)).toBe(true);

    const proposal = await agent.ask(fixture, admin, {
      question: "ラテのレシピで承認待ちの変更案は何ですか？",
      tool: "recipe_proposal_read",
      input: { workflowId: LATTE, proposalId: null },
    });
    expect(proposal.found.slice(0, 3)).toContain("recipe_proposal_read");
    expect(proposal.answer).toMatchObject({
      proposalId,
      state: "waits",
      reason: REASON,
      change: { added: ["Warm the cup"], removed: [] },
    });
    const proposed = stepsIn(proposal.answer);
    expect(proposed).toHaveLength(published.length + 1);
    expect(proposed.find(({ key }) => key === "warm-cup")).toMatchObject({
      label: "Warm the cup",
      kind: "wait",
      seconds: 5,
    });
    expect(proposed.find(({ key }) => key === "pour-latte")?.after).toContain(
      "warm-cup",
    );
    // It belongs to the administrator: for the owner it does not exist.
    const own = { workflowId: LATTE, proposalId };
    expect((await readOnPage(admin, "recipe_proposal.read", own)).status).toBe(
      200,
    );
    const others = await Promise.all([
      readOnPage(owner, "recipe_proposal.read", own),
      readOnPage(owner, "recipe_proposal.read", { ...own, proposalId: null }),
      readOnPage(owner, "recipe_proposal.read", {
        ...own,
        proposalId: "draft_unknown",
      }),
    ]);
    expect(others.map(({ status }) => status)).toEqual([404, 404, 404]);
    expect(new Set(others.map(({ body }) => JSON.stringify(body))).size).toBe(
      1,
    );

    // 5. The robot checks. The lost one reads as expired, and its row and the
    //    seconds that it holds stay for the page and the next submit.
    await runRobotChecks(organisationId, owner);
    const held = await robotRows(organisationId);
    expect(held).toMatchObject({ state: "running", reserved: 300 });
    const checks = await agent.ask(fixture, admin, {
      question: "Did the last robot checks pass?",
      tool: "physics_jobs_read",
    });
    expect(checks.found.slice(0, 3)).toContain("physics_jobs_read");
    expect(checks.answer).toMatchObject({
      jobs: [
        {
          jobId: LOST_JOB,
          state: "expired",
          fault: "lease_expired",
          endedAt: null,
        },
        {
          jobId: DONE_JOB,
          state: "completed",
          result: "completed",
          fault: null,
          simulatedSeconds: 12,
        },
      ],
      more: false,
    });
    const recording = await agent.ask(fixture, admin, {
      question: "ロボットの検証の録画はどのくらいの大きさですか？",
      tool: "physics_recording_read",
      input: { jobId: DONE_JOB },
    });
    expect(recording.found.slice(0, 3)).toContain("physics_recording_read");
    expect(recording.answer).toMatchObject({
      jobId: DONE_JOB,
      recording: {
        cells: { items: [{ cellId: "cell-1", fixture: "deck-oven" }] },
        bytes: 5_120,
        count: 2,
        files: [
          { kind: "recording-segment", bytes: 4_096, sha256: SEGMENT },
          { kind: "cell-checkpoint", bytes: 1_024, sha256: CHECKPOINT },
        ],
        more: false,
      },
    });
    const lost = await readOnPage(viewer, "physics_recording.read", {
      jobId: LOST_JOB,
    });
    expect(lost.body).toMatchObject({
      view: { state: "expired", recording: null },
    });
    expect(await robotRows(organisationId)).toEqual(held);

    // 6. A record that the shop does not have is missing, and a person of
    //    another shop reads nothing.
    for (const [id, input] of [
      ["kitchen_scenario.read", { scenarioId: "no-such-scenario" }],
      ["kitchen_scenario_costs.read", { scenarioId: "no-such-scenario" }],
      ["recipe_steps.read", { workflowId: "no-such-recipe" }],
      ["physics_recording.read", { jobId: "no-such-job" }],
    ] as const)
      expect((await readOnPage(viewer, id, input)).status, id).toBe(404);
    const stranger = await readOnPage(
      { ...outsider, organisationId },
      "kitchen_scenarios.read",
      {},
    );
    expect(stranger.status).toBeGreaterThanOrEqual(403);
    expect(JSON.stringify(stranger.body)).not.toContain(SCENARIO);

    const written = await env.JOURNEY_ARTIFACTS.fetch(
      "http://artifacts/plan-200/reads-kitchen.json",
      {
        method: "PUT",
        body: JSON.stringify({
          status: "passed",
          scenarios: list.answer,
          scenario: scenario.answer,
          costs: { noPrices: noPrices.body, shop: costs.answer },
          steps: steps.answer,
          proposal: proposal.answer,
          proposalForOwner: others[0].body,
          checks: checks.answer,
          recording: recording.answer,
          lostJobRow: held,
        }),
      },
    );
    expect(written.status).toBe(200);
  },
);

type StepRow = Readonly<{
  key: unknown;
  after: unknown;
  equipment: unknown;
}>;

function stepsIn(answer: unknown): readonly StepRow[] {
  return rowsOf(
    isRecord(answer) ? answer.steps : null,
    "items",
  ) as readonly StepRow[];
}

function rows(list: unknown): number {
  return Array.isArray(list) ? list.length : 0;
}

/** The product with the highest price on the Costs page of the shop. */
async function dearestProduct(
  owner: Member,
): Promise<Readonly<{ title: string; price: number }>> {
  const page = await send(
    `${controlBase(owner.organisationId)}/commerce/costs`,
    owner.session,
    "GET",
  );
  const [first] = rowsOf(page.body, "products")
    .filter(isRecord)
    .map(({ productTitle, priceMinor }) => ({
      title: String(productTitle),
      price: Number(priceMinor),
    }))
    .sort((a, b) => b.price - a.price);
  if (first === undefined) throw new Error("The shop has no product");
  return first;
}

async function costsOnPage(owner: Member): Promise<SimulationCostProjection> {
  const page = await send(
    `${controlBase(owner.organisationId)}/kitchen/scenarios/${SCENARIO}/costs-projection`,
    owner.session,
    "GET",
  );
  expect(page.status, JSON.stringify(page.body)).toBe(200);
  if (!isRecord(page.body)) throw new Error("No projection on the page");
  return page.body.projection as SimulationCostProjection;
}

/** An agent proposes a new step to this person, as its tool does. */
async function proposeWarmCup(
  person: Member,
  baseDigest: string,
): Promise<string> {
  const scope = await requireOrganisationExecutionScope(
    env,
    person.organisationId,
  );
  const changes: readonly WorkflowChange[] = [
    {
      kind: "add_step",
      workflow: "latte-order",
      step: "warm-cup",
      label: "Warm the cup",
      stepKind: "wait",
      seconds: 5,
    },
    {
      kind: "connect",
      workflow: "latte-order",
      from: "warm-cup",
      to: "pour-latte",
      outcome: null,
    },
  ];
  const prepared = await prepareWorkflowProposal(env, scope, {
    workflowId: LATTE,
    baseDigest,
    changes,
    reason: REASON,
    findingIds: [],
    sessionId: "session_reads",
    turnId: "turn_reads",
    operationId: "operation_reads",
  });
  if (prepared.kind !== "ready") throw new Error(prepared.message);
  const now = Date.now();
  const staged = await createOperatorConfigurationDraft({
    scope,
    authorizeCommit: () => Promise.resolve(),
    draftId: "draft_reads_latte",
    caseId: "case_reads_latte",
    actorUserId: person.userId,
    actorPersonId: person.personId,
    rawCommand: { family: "workflow_change", change: prepared.command },
    mutationId: "mutation_reads_latte",
    now,
    expiresAt: now + 600_000,
  });
  if (!staged.ok) throw new Error(JSON.stringify(staged.error));
  return staged.value.draftId;
}

/** The row of the lost check and the seconds that it holds. */
async function robotRows(organisationId: OrganisationId): Promise<unknown> {
  return organisationDatabase(organisationId)
    .prepare(
      `SELECT job.state AS state, job.ended_at AS endedAt,
              usage.reserved_wall_seconds AS reserved,
              usage.used_wall_seconds AS used, usage.updated_at AS updatedAt
         FROM kitchen_simulation_job AS job
         JOIN kitchen_simulation_quota_usage AS usage
           ON usage.organisation_id = job.organisation_id
          AND usage.period_key = job.period_key
        WHERE job.organisation_id = ? AND job.job_id = ?`,
    )
    .bind(organisationId, LOST_JOB)
    .first();
}
