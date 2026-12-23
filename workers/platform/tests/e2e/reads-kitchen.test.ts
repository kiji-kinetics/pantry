// What an agent reads of the kitchen (FND-12). A baker saves a trial shift in
// two versions, publishes a latte, gets a proposal for it, and checks a robot
// two times: one check ends, and one is lost. The agent answers from the
// records that the pages show, and no question changes one of them.
import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { prepareWorkflowProposal } from "@kiji-kinetics/area-kitchen/server/bakery/workflow-proposals";
import {
  endSimulationJob,
  recordSimulationChunk,
  startSimulationJob,
  submitSimulationJob,
} from "@kiji-kinetics/area-kitchen/server/simulation/jobs";
import {
  simulationRunKey,
  simulationScenesKey,
} from "@kiji-kinetics/area-kitchen/server/simulation/job-runner";
import { createOperatorConfigurationDraft } from "@kiji-kinetics/area-organisation/server/data/operator-configuration-draft";
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import type { WorkflowChange } from "@kiji-kinetics/bakery-workflow/changes";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { SimulationCostProjection } from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { compileLatte } from "../../../../packages/production-simulation/src/recipes/bakery/latte";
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

const LAYOUT = "reads-floor";
const SCENARIO = "bun-morning";
const LATTE = "latte-reads";
const REASON = "The cup is cold when the drink is poured.";
const DONE_JOB = "reads-robot-done";
const LOST_JOB = "reads-robot-lost";
const SEGMENT = "a".repeat(64);
const CHECKPOINT = "b".repeat(64);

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

async function saved(
  person: Member,
  path: string,
  body: object,
): Promise<Record<string, unknown>> {
  const answer = await send(
    `${controlBase(person.organisationId)}${path}`,
    person.session,
    "POST",
    body,
  );
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  if (!isRecord(answer.body)) throw new Error(`No answer of ${path}`);
  return answer.body;
}

/** A floor with a mixer of 0.75 kW and a deck oven of 4.2 kW. */
async function saveFloor(owner: Member): Promise<string> {
  const machine = (
    instanceId: string,
    modelId: string,
    label: string,
    x: number,
    ratedKw: number,
  ) => ({
    instanceId,
    modelId,
    label,
    x,
    z: 0,
    rotY: x < 0 ? Math.PI / 2 : -Math.PI / 2,
    halfWidth: 0.55,
    halfDepth: 0.4,
    handoffOffset: [0, 0.8],
    capacity: 1,
    ratedKw,
  });
  const { summary } = await saved(owner, "/kitchen/floor-layouts", {
    expectedRevision: null,
    document: {
      schema: "floor_layout.v1",
      layoutId: LAYOUT,
      locationId: "location_cafe",
      title: "Small kitchen",
      templateRoomId: null,
      widthMeters: 5,
      depthMeters: 4,
      ceilingHeightMeters: 2.7,
      polygon: null,
      zones: [],
      walls: [],
      doors: [],
      windows: [],
      equipment: [
        machine("mixer-1", "station-mixer", "Mixer", -1.5, 0.75),
        machine("oven-1", "station-oven", "Deck oven", 1.5, 4.2),
      ],
    },
  });
  if (!isRecord(summary) || typeof summary.currentDigest !== "string")
    throw new Error("No digest of the floor");
  return summary.currentDigest;
}

/** Two batches of one product: 10 minutes at the mixer, 30 in the oven. */
async function saveScenario(
  owner: Member,
  floorLayoutDigest: string,
  expectedRevision: number | null,
  { product, staff }: Readonly<{ product: string; staff: readonly string[] }>,
): Promise<void> {
  const step = (
    stepKey: string,
    label: string,
    station: string,
    durationSeconds: number,
    prerequisites: readonly string[],
  ) => ({
    stepKey,
    label,
    kind: stepKey === "bake" ? "wait" : "work",
    semanticRole: stepKey === "bake" ? "bake" : "prep",
    durationSeconds,
    equipmentIds: [station],
    stationId: station,
    workerIds: stepKey === "bake" ? [] : ["baker-1"],
    prerequisites,
  });
  await saved(owner, "/kitchen/scenarios", {
    expectedRevision,
    document: {
      schema: "customer_scenario.v1",
      scenarioId: SCENARIO,
      locationId: "location_cafe",
      title: "Bun morning",
      note: "Try the second oven later.",
      floorLayoutId: LAYOUT,
      floorLayoutDigest,
      walkSpeedPreset: "standard",
      shiftStartMinute: 360,
      shiftHorizonSeconds: 28_800,
      staff: staff.map((label, index) => ({
        workerId: `baker-${index + 1}`,
        label,
        initialStationId: "mixer-1",
        shiftStartMinute: 360,
        shiftEndMinute: 840,
        hourlyRateMinor: 1_500,
      })),
      workflows: [
        {
          workflowId: "buns",
          productId: "trial-bun",
          productName: product,
          commerceInventoryItemId: null,
          batchYieldPieces: 12,
          outputDestinationId: "packed-buns",
          outputDestinationRole: "packed",
          steps: [
            step("mix", "Mix the dough", "mixer-1", 600, []),
            step("bake", "Bake", "oven-1", 1_800, ["mix"]),
          ],
        },
      ],
      demand: {
        kind: "manual",
        arrivals: [{ workflowId: "buns", offsetSeconds: 0, batches: 2 }],
      },
      calibration: {
        rejectRatePct: 0,
        shelfWastePct: 10,
        orderSlaSeconds: 3_600,
        electricityRateMinorPerKwh: 32,
        seed: 42,
      },
    },
  });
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

/** The owner publishes the latte. The answer is the digest of its steps. */
async function publishLatte(owner: Member): Promise<string> {
  const { receipt } = await saved(owner, `/bakery/workflows/${LATTE}/apply`, {
    document: importScenario(await compileLatte({ revision: 1, milkG: 180 }), {
      title: "Latte",
      recipe: "latte",
    }),
    baseDigest: null,
  });
  if (!isRecord(receipt) || typeof receipt.digest !== "string")
    throw new Error("No receipt of the latte");
  return receipt.digest;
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

/** Two checks through the store of the jobs: one ends, and one gets lost. */
async function runRobotChecks(
  organisationId: OrganisationId,
  owner: Member,
): Promise<void> {
  const scope = await requireOrganisationExecutionScope(env, organisationId);
  const start = Date.now() - 60 * 60_000;
  const submit = async (jobId: string, title: string, at: number) => {
    const job = await submitSimulationJob(
      scope,
      {
        jobId,
        target: { kind: "layout", id: LAYOUT, title },
        scenarioDigest: "c".repeat(64),
        expectedSteps: 6_000,
        requestedBy: owner.userId,
      },
      at,
    );
    if (!job.ok) throw new Error(job.error);
    expect(await startSimulationJob(scope, jobId, at)).toBe(true);
  };
  await submit(DONE_JOB, "Small kitchen", start);
  await env.ARCHIVE.put(
    simulationScenesKey(scope, DONE_JOB),
    JSON.stringify([{ cell: { cellId: "cell-1", fixture: "deck-oven" } }]),
  );
  await env.ARCHIVE.put(
    simulationRunKey(scope, DONE_JOB),
    JSON.stringify({
      artifacts: [
        { digest: SEGMENT, role: "recording-segment", byteLength: 4_096 },
        { digest: CHECKPOINT, role: "cell-checkpoint", byteLength: 1_024 },
      ],
    }),
  );
  await recordSimulationChunk(
    scope,
    DONE_JOB,
    {
      progressSteps: 6_000,
      usedWallSeconds: 30,
      snapshotId: "snapshot-1",
      runStatus: "completed",
    },
    start + 20_000,
  );
  await endSimulationJob(
    scope,
    DONE_JOB,
    {
      event: "complete",
      storedSummaries: 1,
      failedTask: null,
      usedWallSeconds: 30,
    },
    start + 30_000,
  );
  await submit(LOST_JOB, "Small kitchen, night", start + 40_000);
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
