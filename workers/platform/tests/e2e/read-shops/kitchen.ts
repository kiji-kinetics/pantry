import { env } from "cloudflare:workers";
import { expect } from "vitest";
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
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { isRecord } from "@kiji-kinetics/std";
import { compileLatte } from "../../../../../packages/production-simulation/src/recipes/bakery/latte";
import { requireOrganisationExecutionScope } from "../../organisation-execution-fixture";
import { controlBase, send } from "../device-fleet-support";
import { type Member } from "../memory-support";

export const LAYOUT = "reads-floor";

export const SCENARIO = "bun-morning";

export const LATTE = "latte-reads";

export const DONE_JOB = "reads-robot-done";

export const LOST_JOB = "reads-robot-lost";

export const SEGMENT = "a".repeat(64);

export const CHECKPOINT = "b".repeat(64);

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
export async function saveFloor(owner: Member): Promise<string> {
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
export async function saveScenario(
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

/** The owner publishes the latte. The answer is the digest of its steps. */
export async function publishLatte(owner: Member): Promise<string> {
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

/** Two checks through the store of the jobs: one ends, and one gets lost. */
export async function runRobotChecks(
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
