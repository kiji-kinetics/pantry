// The purge of an Organisation deletes its Kitchen files in R2: the saved
// runs, the staged runs, the run artifacts and the recipe workflow revisions,
// proposals and findings. Each R2 prefix of the purge catalogue is empty for
// the purged Organisation, and the files of another Organisation stay.
import { env } from "cloudflare:workers";
import { expect, it, type TestContext } from "vitest";

import {
  importScenario,
  type BakeryWorkflowDocument,
} from "@kiji-kinetics/bakery-workflow";
import type { WorkflowChange } from "@kiji-kinetics/bakery-workflow/changes";
import { parseRunSnapshot } from "@kiji-kinetics/bakery-model/bakery-run-snapshot";
import { prepareWorkflowProposal } from "@kiji-kinetics/area-kitchen/server/bakery/workflow-proposals";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import {
  PURGE_R2_PREFIXES,
  purgeR2Prefix,
} from "@kiji-kinetics/tenancy/data/purge-catalogue";
import { compileLatte } from "../../../../packages/production-simulation/src/recipes/bakery/latte";
import failed from "../fixtures/bakery-persistent-failure.json";
import { requireOrganisationExecutionScope } from "../organisation-execution-fixture";
import { controlRequest } from "./organisation-fixture";
import { controlBase, send } from "./device-fleet-support";
import {
  erasedTableResidue,
  purgeOrganisation,
  purgeOwner,
} from "./purge-support";

declare module "vitest" {
  interface TaskMeta {
    kitchenFilesErasure?: Record<string, unknown>;
  }
}

const WORKFLOW = "latte-erasure";
const KITCHEN_ROOTS = [
  "bakery-runs",
  "bakery-run-prepared",
  "bakery-run-artifacts",
  "bakery-run-published",
  "bakery-workflows",
  "bakery-layouts",
  "bakery-scenarios",
] as const;

it(
  "deletes the saved, staged and published Kitchen files and the workflow documents of a purged Organisation, and keeps those of another",
  kitchenFilesErasureJourney,
  180_000,
);

async function kitchenFilesErasureJourney({ task }: TestContext) {
  const purged = await purgeOwner("kitchen-erasure-owner", "Kitchen erasure");
  const kept = await purgeOwner("kitchen-kept-owner", "Kitchen kept");

  // Input: the owner stages a run, stores its artifacts and saves it, and
  // applies a recipe workflow with findings and an agent's proposal.
  await stageAndSaveRun(purged);
  const digest = await applyWorkflow(purged);
  const findings = await controlRequest(
    purged.client,
    `${workflowPath(purged.organisationId)}/findings`,
    { digest, findings: [] },
  );
  expect(findings.status, await findings.clone().text()).toBe(200);
  const proposal = await prepareWorkflowProposal(
    env,
    await requireOrganisationExecutionScope(env, purged.organisationId),
    {
      workflowId: WORKFLOW,
      baseDigest: digest,
      changes: warmCup(),
      reason: "The cup is cold when the drink is poured.",
      findingIds: [],
      sessionId: "session-kitchen-erasure",
      turnId: "turn-kitchen-erasure",
      operationId: "operation-kitchen-erasure",
    },
  );
  expect(proposal.kind).toBe("ready");
  await saveFloorLayoutAndScenario(purged);
  // The other Organisation stages a run, applies a workflow, and saves a layout & scenario.
  await stageRun(kept);
  await applyWorkflow(kept);
  await saveFloorLayoutAndScenario(kept);

  const before = await kitchenObjectCounts(purged.organisationId);
  expect(before["bakery-runs"]).toBe(1);
  expect(before["bakery-run-prepared"]).toBe(1);
  expect(before["bakery-run-artifacts"]).toBe(1);
  expect(before["bakery-run-published"]).toBe(failed.artifacts.length);
  // The revision, the proposal document and the findings.
  expect(before["bakery-workflows"]).toBe(3);
  expect(before["bakery-layouts"]).toBe(1);
  expect(before["bakery-scenarios"]).toBe(1);
  const keptBefore = await kitchenObjectCounts(kept.organisationId);
  expect(keptBefore["bakery-run-prepared"]).toBe(1);
  expect(keptBefore["bakery-workflows"]).toBe(1);
  expect(keptBefore["bakery-layouts"]).toBe(1);
  expect(keptBefore["bakery-scenarios"]).toBe(1);

  await purgeOrganisation(purged);

  // Each R2 prefix of the purged Organisation is empty.
  const after: Record<string, number> = {};
  for (const entry of PURGE_R2_PREFIXES)
    after[entry.root] = await objectCount(
      purgeR2Prefix(entry, purged.organisationId),
    );
  expect(
    Object.values(after).every((count) => count === 0),
    JSON.stringify(after),
  ).toBe(true);
  expect(await erasedTableResidue(purged.organisationId)).toEqual({});
  // The files of the other Organisation stay.
  expect(await kitchenObjectCounts(kept.organisationId)).toEqual(keptBefore);

  task.meta.kitchenFilesErasure = {
    purged: purged.organisationId,
    kept: kept.organisationId,
    before,
    after,
    keptAfter: keptBefore,
  };
}

function runsPath(organisationId: OrganisationId): string {
  return `/v1/control/organisations/${organisationId}/bakery/runs`;
}

function workflowPath(organisationId: OrganisationId): string {
  return `/v1/control/organisations/${organisationId}/bakery/workflows/${WORKFLOW}`;
}

type Owner = Awaited<ReturnType<typeof purgeOwner>>;

async function runBody(): Promise<
  Readonly<{ id: string; body: Record<string, unknown> }>
> {
  const snapshot = parseRunSnapshot({
    name: "Failed cell at 30 seconds",
    document: { kind: "saved", document: failed.document, artifacts: [] },
  });
  if (snapshot === null) throw new Error("Invalid native acceptance fixture");
  const id = await sha256Hex(snapshot.content);
  return {
    id,
    body: {
      expectedId: id,
      name: snapshot.name,
      document: JSON.parse(snapshot.file),
    },
  };
}

/** Stages a run, and returns the artifacts that the page must still send. */
async function stageRun(owner: Owner): Promise<readonly string[]> {
  const { id, body } = await runBody();
  const staged = await controlRequest(
    owner.client,
    `${runsPath(owner.organisationId)}/prepared/${id}`,
    body,
  );
  const reply: unknown = await staged.json();
  expect(staged.status, JSON.stringify(reply)).toBe(200);
  if (!isRecord(reply) || !Array.isArray(reply.missing))
    throw new Error("The stage gave no missing list");
  return reply.missing;
}

async function stageAndSaveRun(owner: Owner): Promise<void> {
  const { id, body } = await runBody();
  const path = runsPath(owner.organisationId);
  const digests = failed.artifacts.map((artifact) => artifact.digest);
  expect([...(await stageRun(owner))].sort()).toEqual([...digests].sort());
  const [first, ...rest] = failed.artifacts;
  for (const artifact of failed.artifacts) {
    const stored = await controlRequest(
      owner.client,
      `${path}/prepared/${id}/artifacts/${artifact.digest}`,
      { content: artifact.content },
    );
    expect(stored.status, await stored.clone().text()).toBe(200);
    // After the first artifact, the stage asks only for the others.
    if (artifact === first)
      expect([...(await stageRun(owner))].sort()).toEqual(
        rest.map((other) => other.digest).sort(),
      );
  }
  expect(await stageRun(owner)).toEqual([]);
  const saved = await controlRequest(owner.client, path, body);
  expect(saved.status, await saved.clone().text()).toBe(201);
  // Publication copied the artifacts to the run and removed the staging. The
  // owner prepares the run again and stages one artifact, then abandons it.
  expect([...(await stageRun(owner))].sort()).toEqual([...digests].sort());
  if (first === undefined) throw new Error("The fixture has no artifact");
  const abandoned = await controlRequest(
    owner.client,
    `${path}/prepared/${id}/artifacts/${first.digest}`,
    { content: first.content },
  );
  expect(abandoned.status, await abandoned.clone().text()).toBe(200);
}

async function applyWorkflow(owner: Owner): Promise<string> {
  const document: BakeryWorkflowDocument = importScenario(
    await compileLatte({ revision: 1, milkG: 180 }),
    { title: "Latte", recipe: "latte" },
  );
  const applied = await controlRequest(
    owner.client,
    `${workflowPath(owner.organisationId)}/apply`,
    { document, baseDigest: null },
  );
  const body: unknown = await applied.json();
  expect(applied.status, JSON.stringify(body)).toBe(200);
  if (
    !isRecord(body) ||
    !isRecord(body.receipt) ||
    typeof body.receipt.digest !== "string"
  )
    throw new Error("The apply gave no receipt");
  return body.receipt.digest;
}

function warmCup(): readonly WorkflowChange[] {
  return [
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
}

async function saveFloorLayoutAndScenario(owner: Owner): Promise<void> {
  const base = controlBase(owner.organisationId);
  const layoutRes = await send(
    `${base}/kitchen/floor-layouts`,
    owner.client.session,
    "POST",
    {
      expectedRevision: null,
      document: {
        schema: "floor_layout.v1",
        layoutId: "erasure-layout",
        locationId: "location_cafe",
        title: "Erasure kitchen",
        templateRoomId: null,
        widthMeters: 6,
        depthMeters: 4,
        ceilingHeightMeters: 2.8,
        polygon: null,
        zones: [],
        walls: [],
        doors: [],
        windows: [],
        equipment: [
          {
            instanceId: "oven-1",
            modelId: "station-oven",
            label: "Oven 1",
            x: 1.5,
            z: 0,
            rotY: 0,
            halfWidth: 0.55,
            halfDepth: 0.425,
            handoffOffset: [0, 0.84],
            capacity: 2,
            ratedKw: 4.2,
          },
        ],
      },
    },
  );
  const layoutBody = layoutRes.body;
  expect(layoutRes.status, JSON.stringify(layoutBody)).toBe(200);
  if (
    !isRecord(layoutBody) ||
    !isRecord(layoutBody.summary) ||
    typeof layoutBody.summary.currentDigest !== "string"
  ) {
    throw new Error("Expected floor layout summary digest");
  }
  const scenarioRes = await send(
    `${base}/kitchen/scenarios`,
    owner.client.session,
    "POST",
    {
      expectedRevision: null,
      document: {
        schema: "customer_scenario.v1",
        scenarioId: "erasure-scenario",
        locationId: "location_cafe",
        title: "Erasure scenario",
        note: "Test erasure",
        floorLayoutId: "erasure-layout",
        floorLayoutDigest: layoutBody.summary.currentDigest,
        walkSpeedPreset: "standard",
        shiftStartMinute: 360,
        shiftHorizonSeconds: 14_400,
        staff: [
          {
            workerId: "baker-1",
            label: "Baker 1",
            initialStationId: "oven-1",
            shiftStartMinute: 360,
            shiftEndMinute: 600,
            hourlyRateMinor: 1400,
          },
        ],
        workflows: [
          {
            workflowId: "bake-bun",
            productId: "bun",
            productName: "Sweet bun",
            commerceInventoryItemId: null,
            batchYieldPieces: 12,
            outputDestinationId: "packed-buns",
            outputDestinationRole: "packed",
            steps: [
              {
                stepKey: "bake",
                label: "Bake buns",
                kind: "wait",
                semanticRole: "bake",
                durationSeconds: 600,
                equipmentIds: ["oven-1"],
                stationId: "oven-1",
                workerIds: [],
                prerequisites: [],
              },
            ],
          },
        ],
        demand: {
          kind: "manual",
          arrivals: [{ workflowId: "bake-bun", offsetSeconds: 0, batches: 1 }],
        },
        calibration: {
          rejectRatePct: 0,
          shelfWastePct: 0,
          orderSlaSeconds: 900,
          electricityRateMinorPerKwh: 32,
          seed: 1,
        },
      },
    },
  );
  expect(scenarioRes.status, JSON.stringify(scenarioRes.body)).toBe(200);
}

async function kitchenObjectCounts(
  organisationId: OrganisationId,
): Promise<Readonly<Record<string, number>>> {
  const counts: Record<string, number> = {};
  for (const root of KITCHEN_ROOTS) {
    const entry = PURGE_R2_PREFIXES.find((prefix) => prefix.root === root);
    if (entry === undefined) throw new Error(`${root} is not in the catalogue`);
    counts[root] = await objectCount(purgeR2Prefix(entry, organisationId));
  }
  return counts;
}

async function objectCount(prefix: string): Promise<number> {
  let count = 0;
  let cursor: string | undefined;
  while (true) {
    const page = await env.ARCHIVE.list({ prefix, cursor, limit: 1_000 });
    count += page.objects.length;
    if (!page.truncated) return count;
    cursor = page.cursor;
  }
}
