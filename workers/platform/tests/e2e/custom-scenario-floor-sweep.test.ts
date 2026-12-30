// Plan 107 (Phase 2): Custom tenant floor layouts, customer-authored workflows,
// bounded 6-variant Tier-1 sweeps, legacy bakery_scenario one-way import (D8),
// cross-organisation isolation, editable world/demand draft unlocks, and Sous
// Chef Phase 2 tools. Each save, delete and restore of a floor or a scenario
// is an operation (FND-12): the Simulator sends it, and the agent asks for it
// on a card of the person who asked.
import { http } from "msw";
import { expect, it } from "vitest";
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import { applyWorkflowChanges } from "@kiji-kinetics/bakery-workflow/changes";
import { compileDraft } from "@kiji-kinetics/bakery-workflow/draft";
import {
  parseKitchenFloorLayoutListResponse,
  parseKitchenScenarioListResponse,
  parseKitchenScenarioRevisionListResponse,
  parseKitchenScenarioSweepResponse,
} from "@kiji-kinetics/kitchen-control-api";
import { isRecord } from "@kiji-kinetics/std";
import { compileLatte } from "../../../../packages/production-simulation/src/recipes/bakery/latte";
import {
  chatDirect,
  chatThrough,
  lastOutput,
  replyToModel,
  toolValue,
  writeArtifact,
  type Journey,
  type Script,
} from "./bake-support";
import { controlBase, send } from "./device-fleet-support";
import {
  installMemoryFixture,
  joinMember,
  type Member,
} from "./memory-support";
import { network } from "./network";
import { allowWaitingOperation, waitingOperations } from "./operation-support";
import {
  deleteLayout,
  deleteScenario,
  layoutSummary,
  restoreScenario,
  saveLayout,
  saveScenario,
} from "./simulator-support";

const LOCATION_ID = "location_atelier";
const LAYOUT_ID = "atelier-6x4";
const SCENARIO_ID = "cardamom-morning";
const SPARE_LAYOUT_ID = "spare-floor";
const AGENT_LAYOUT_ID = "agent-floor";

type Phase2Journey = Journey & {
  layoutDocV2: Record<string, unknown>;
};

function makeCustomLayout(
  title = "Atelier 6m x 4m Kitchen",
  oven2Capacity = 2,
): Record<string, unknown> {
  return {
    schema: "floor_layout.v1",
    layoutId: LAYOUT_ID,
    locationId: LOCATION_ID,
    title,
    templateRoomId: null,
    widthMeters: 6,
    depthMeters: 4,
    ceilingHeightMeters: 2.8,
    polygon: null,
    zones: [
      {
        id: "main-bake",
        label: "Main baking hall",
        kind: "main",
        x0: -3,
        z0: -2,
        x1: 3,
        z1: 2,
      },
    ],
    walls: [
      {
        id: "center-baffle",
        x0: 0,
        z0: -1.6,
        x1: 0,
        z1: -0.2,
        thickness: 0.14,
        height: 1.8,
        exterior: false,
      },
    ],
    doors: [
      {
        id: "front-door",
        label: "Shop entrance",
        hingeX: -2.9,
        hingeZ: 1.9,
        leafX: -2.0,
        leafZ: 1.9,
        width: 0.9,
        height: 2.1,
        swingRad: -Math.PI / 2,
      },
    ],
    windows: [],
    equipment: [
      {
        instanceId: "mixer-1",
        modelId: "station-mixer",
        label: "Planetary Mixer",
        x: -2.1,
        z: -0.9,
        rotY: Math.PI / 2,
        halfWidth: 0.6,
        halfDepth: 0.325,
        handoffOffset: [0, 0.76],
        capacity: 1,
        ratedKw: 0.75,
      },
      {
        instanceId: "bench-1",
        modelId: "stage",
        label: "Shaping Bench",
        x: -2.1,
        z: 0.7,
        rotY: Math.PI / 2,
        halfWidth: 0.6,
        halfDepth: 0.325,
        handoffOffset: [0, 0.76],
        capacity: 2,
        ratedKw: 0,
      },
      {
        instanceId: "oven-1",
        modelId: "station-oven",
        label: "Deck Oven A",
        x: 2.0,
        z: -1.1,
        rotY: -Math.PI / 2,
        halfWidth: 0.55,
        halfDepth: 0.425,
        handoffOffset: [0, 0.84],
        capacity: 2,
        ratedKw: 4.2,
      },
      {
        instanceId: "oven-2",
        modelId: "station-oven",
        label: "Deck Oven B",
        x: 2.0,
        z: 0.5,
        rotY: -Math.PI / 2,
        halfWidth: 0.55,
        halfDepth: 0.425,
        handoffOffset: [0, 0.84],
        capacity: oven2Capacity,
        ratedKw: 4.2,
      },
      {
        instanceId: "pack-1",
        modelId: "pack",
        label: "Packing Counter",
        x: 0.0,
        z: 1.4,
        rotY: 0,
        halfWidth: 0.6,
        halfDepth: 0.325,
        handoffOffset: [0, -0.76],
        capacity: 2,
        ratedKw: 0,
      },
    ],
  };
}

function makeCustomScenario(layoutDigest: string): Record<string, unknown> {
  return {
    schema: "customer_scenario.v1",
    scenarioId: SCENARIO_ID,
    locationId: LOCATION_ID,
    title: "Cardamom croissant morning rush",
    note: "Custom product workflow on 6m x 4m kitchen with 2 ovens and 1 mixer",
    floorLayoutId: LAYOUT_ID,
    floorLayoutDigest: layoutDigest,
    walkSpeedPreset: "standard",
    shiftStartMinute: 360,
    shiftHorizonSeconds: 28_800,
    staff: [
      {
        workerId: "baker-1",
        label: "Head Baker",
        initialStationId: "mixer-1",
        shiftStartMinute: 360,
        shiftEndMinute: 840,
        hourlyRateMinor: 1600,
      },
    ],
    workflows: [
      {
        workflowId: "cardamom-croissant",
        productId: "cardamom-croissant",
        productName: "Cardamom croissant",
        commerceInventoryItemId: null,
        batchYieldPieces: 12,
        outputDestinationId: "croissant-counter",
        outputDestinationRole: "serving",
        steps: [
          {
            stepKey: "mix-dough",
            label: "Mix cardamom dough",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: 360,
            equipmentIds: ["mixer-1"],
            stationId: "mixer-1",
            workerIds: ["baker-1"],
            prerequisites: [],
          },
          {
            stepKey: "shape-trays",
            label: "Laminate and shape",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: 420,
            equipmentIds: ["bench-1"],
            stationId: "bench-1",
            workerIds: ["baker-1"],
            prerequisites: ["mix-dough"],
          },
          {
            stepKey: "bake-oven",
            label: "Bake in deck oven",
            kind: "wait",
            semanticRole: "bake",
            durationSeconds: 900,
            equipmentIds: ["oven-1"],
            stationId: "oven-1",
            workerIds: [],
            prerequisites: ["shape-trays"],
          },
          {
            stepKey: "pack-serve",
            label: "Glaze and tray for counter",
            kind: "work",
            semanticRole: "serve",
            durationSeconds: 240,
            equipmentIds: ["pack-1"],
            stationId: "pack-1",
            workerIds: ["baker-1"],
            prerequisites: ["bake-oven"],
          },
        ],
      },
    ],
    demand: {
      kind: "manual",
      arrivals: [
        { workflowId: "cardamom-croissant", offsetSeconds: 0, batches: 2 },
        { workflowId: "cardamom-croissant", offsetSeconds: 1800, batches: 2 },
      ],
    },
    calibration: {
      rejectRatePct: 0,
      shelfWastePct: 4,
      orderSlaSeconds: 3600,
      electricityRateMinorPerKwh: 32,
      seed: 107,
    },
  };
}

function scripts(journey: Phase2Journey): Readonly<Record<string, Script>> {
  return {
    READLAYOUT: {
      tool: "kitchen_floor_layout_read",
      args: () => ({ locationId: LOCATION_ID, layoutId: LAYOUT_ID }),
      ask: ["kitchen.scenario.read"],
    },
    // The agent gives no revision: the server takes the layout of now.
    SETLAYOUT: {
      tool: "kitchen_floor_layout_save",
      args: () => ({
        document: journey.layoutDocV2,
        expectedRevision: null,
      }),
      ask: ["kitchen.scenario.edit"],
    },
    DELETELAYOUT: {
      tool: "kitchen_floor_layout_delete",
      args: () => ({ layoutId: AGENT_LAYOUT_ID, expectedRevision: null }),
      ask: ["kitchen.scenario.edit"],
    },
    RESTORE: {
      tool: "kitchen_scenario_restore",
      args: () => ({
        scenarioId: SCENARIO_ID,
        version: 1,
        expectedRevision: null,
      }),
      ask: ["kitchen.scenario.edit"],
    },
    SWEEPSCENARIO: {
      tool: "kitchen_scenario_sweep",
      args: () => ({
        scenarioId: SCENARIO_ID,
        variants: [
          {
            variantId: "agent-1-staff",
            label: "1 staff · 100%",
            staffCount: 1,
            equipmentCapacityOverrides: {},
            demandScalePct: 100,
            walkSpeedPreset: null,
          },
          {
            variantId: "agent-3-staff",
            label: "3 staff · 100%",
            staffCount: 3,
            equipmentCapacityOverrides: { "oven-1": 4 },
            demandScalePct: 100,
            walkSpeedPreset: "brisk",
          },
        ],
      }),
      ask: ["kitchen.scenario.run"],
    },
  };
}

it(
  "creates a custom 6m x 4m floor layout and custom product workflow, runs a 6-variant sweep, imports a legacy scenario, isolates organisations, and runs Sous Chef Phase 2 tools",
  { timeout: 420_000 },
  customScenarioFloorSweepJourney,
);

async function customScenarioFloorSweepJourney(): Promise<void> {
  const fixture = await installMemoryFixture();
  const { organisationId, author: owner, viewer } = fixture;
  const operator: Member = await joinMember(
    organisationId,
    "phase2-operator",
    "operator",
  );
  const otherOrg = await installMemoryFixture();

  const journey: Phase2Journey = {
    outputs: {},
    offered: new Set(),
    inventoryItemId: "",
    proposalId: "",
    layoutDocV2: makeCustomLayout("Atelier 6m x 4m Kitchen (rev 2)", 3),
  };

  network.use(
    http.post(
      "https://openrouter.ai/api/v1/chat/completions",
      replyToModel.bind(null, journey, scripts.bind(null, journey)),
    ),
  );

  const base = controlBase(organisationId);

  // 1. Validate geometric rejection (overlapping equipment -> 422) and viewer refusal (404).
  const overlapping = makeCustomLayout();
  const eqList = overlapping.equipment as Record<string, unknown>[];
  eqList[1] = { ...eqList[1], x: -2.1, z: -0.9 };
  const badOverlap = await saveLayout(fixture, operator, overlapping);
  expect(badOverlap.status).toBe(422);
  expect(badOverlap.body).toMatchObject({ error: "floor_layout_invalid" });

  const viewerLayoutSave = await saveLayout(
    fixture,
    viewer,
    makeCustomLayout(),
  );
  expect(viewerLayoutSave.status).toBe(404);
  expect(viewerLayoutSave.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  // 2. Operator saves the 6m x 4m custom layout with 2 ovens + 1 mixer.
  const savedLayout = await saveLayout(fixture, operator, makeCustomLayout());
  expect(savedLayout.status, JSON.stringify(savedLayout.body)).toBe(200);
  expect(savedLayout.body).toMatchObject({
    outcome: { layoutId: LAYOUT_ID, revision: 1, changed: true },
  });
  const layoutDigest = (await layoutSummary(fixture, viewer, LAYOUT_ID))
    .currentDigest;

  // The same layout again writes nothing: no revision is new.
  const sameLayout = await saveLayout(fixture, operator, makeCustomLayout(), 1);
  expect(sameLayout.body).toMatchObject({
    outcome: { layoutId: LAYOUT_ID, revision: 1, changed: false },
  });

  // A stale revision is refused 409, and so is a second "new" layout with
  // the id of this one.
  const staleLayout = await saveLayout(
    fixture,
    operator,
    makeCustomLayout("Stale"),
    99,
  );
  expect(staleLayout.status).toBe(409);
  expect(staleLayout.body).toMatchObject({ error: "floor_layout_stale" });
  const secondNew = await saveLayout(
    fixture,
    operator,
    makeCustomLayout("A second new layout"),
  );
  expect(secondNew.status).toBe(409);

  // List & readback work for viewer.
  const listLayouts = await send(
    `${base}/kitchen/floor-layouts?locationId=${encodeURIComponent(LOCATION_ID)}`,
    viewer.session,
    "GET",
  );
  expect(listLayouts.status).toBe(200);
  const parsedLayouts = parseKitchenFloorLayoutListResponse(listLayouts.body);
  expect(parsedLayouts?.layouts).toHaveLength(1);
  expect(parsedLayouts?.layouts[0]?.layoutId).toBe(LAYOUT_ID);

  // 3. Owner saves the custom Cardamom croissant scenario (operator refused 404).
  const scenarioDoc = makeCustomScenario(layoutDigest);
  const opSaveScenario = await saveScenario(fixture, operator, scenarioDoc);
  expect(opSaveScenario.status).toBe(404);
  expect(opSaveScenario.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  const savedScenario = await saveScenario(fixture, owner, scenarioDoc);
  expect(savedScenario.status, JSON.stringify(savedScenario.body)).toBe(200);
  expect(savedScenario.body).toMatchObject({
    outcome: { scenarioId: SCENARIO_ID, revision: 1, changed: true },
  });

  const listScenarios = await send(
    `${base}/kitchen/scenarios`,
    viewer.session,
    "GET",
  );
  expect(listScenarios.status).toBe(200);
  const parsedScenarios = parseKitchenScenarioListResponse(listScenarios.body);
  expect(parsedScenarios?.scenarios.map((s) => s.scenarioId)).toContain(
    SCENARIO_ID,
  );

  // 4. Run a 6-variant Tier-1 sweep varying staffing, oven capacity & demand scale.
  const sixVariants = [
    {
      variantId: "v1-1staff-100",
      label: "1 staff · 1 oven slot · 100%",
      staffCount: 1,
      equipmentCapacityOverrides: { "oven-1": 1 },
      demandScalePct: 100,
      walkSpeedPreset: "standard",
    },
    {
      variantId: "v2-2staff-100",
      label: "2 staff · 2 oven slots · 100%",
      staffCount: 2,
      equipmentCapacityOverrides: { "oven-1": 2 },
      demandScalePct: 100,
      walkSpeedPreset: "standard",
    },
    {
      variantId: "v3-3staff-100",
      label: "3 staff · 4 oven slots · 100%",
      staffCount: 3,
      equipmentCapacityOverrides: { "oven-1": 4, "mixer-1": 2 },
      demandScalePct: 100,
      walkSpeedPreset: "brisk",
    },
    {
      variantId: "v4-1staff-200",
      label: "1 staff · 2 oven slots · 200%",
      staffCount: 1,
      equipmentCapacityOverrides: { "oven-1": 2 },
      demandScalePct: 200,
      walkSpeedPreset: "standard",
    },
    {
      variantId: "v5-2staff-200",
      label: "2 staff · 2 oven slots · 200%",
      staffCount: 2,
      equipmentCapacityOverrides: { "oven-1": 2 },
      demandScalePct: 200,
      walkSpeedPreset: "standard",
    },
    {
      variantId: "v6-3staff-200",
      label: "3 staff · 4 oven slots · 200%",
      staffCount: 3,
      equipmentCapacityOverrides: { "oven-1": 4, "mixer-1": 2 },
      demandScalePct: 200,
      walkSpeedPreset: "brisk",
    },
  ];
  const sweepRes = await send(
    `${base}/kitchen/scenarios/${SCENARIO_ID}/sweep`,
    operator.session,
    "POST",
    { variants: sixVariants },
  );
  expect(sweepRes.status, JSON.stringify(sweepRes.body)).toBe(200);
  const swept = parseKitchenScenarioSweepResponse(sweepRes.body);
  if (swept === null) throw new Error("Invalid sweep response");
  expect(swept.variants).toHaveLength(6);
  for (const row of swept.variants) {
    expect(row.status).toBe("completed");
    expect(row.energyKwh).toBeGreaterThan(0);
    expect(row.producedPieces).toBeGreaterThan(0);
  }
  const v1 = swept.variants[0]!;
  const v3 = swept.variants[2]!;
  const v4 = swept.variants[3]!;
  const v6 = swept.variants[5]!;
  // More staff & oven slots finishes earlier than 1 staff & 1 slot.
  expect(v3.completedAtSeconds).toBeLessThan(v1.completedAtSeconds);
  expect(v6.completedAtSeconds).toBeLessThan(v4.completedAtSeconds);
  // 200% demand produces double the pieces of 100% demand.
  expect(v6.producedPieces).toBe(v3.producedPieces * 2);

  // Over-limit sweep (> 16 variants) is rejected 422.
  const tooMany = await send(
    `${base}/kitchen/scenarios/${SCENARIO_ID}/sweep`,
    operator.session,
    "POST",
    {
      variants: Array.from({ length: 17 }, (_, i) => ({
        variantId: `too-many-${i}`,
        label: `Too many ${i}`,
        staffCount: 1,
        equipmentCapacityOverrides: {},
        demandScalePct: 100,
        walkSpeedPreset: null,
      })),
    },
  );
  expect(tooMany.status).toBe(422);

  // 5. Legacy bakery_scenario one-way import (D8) succeeds and sweeps.
  const legacyRes = await send(
    `${base}/kitchen/scenarios/import-legacy`,
    owner.session,
    "POST",
    {
      locationId: LOCATION_ID,
      legacyCopy: {
        id: "legacy-morning-1",
        name: "Legacy Morning Shift",
        note: "Imported from entity plane",
        procedureId: "proc-1",
        fingerprint: "a".repeat(64),
        settings: {
          batchCount: 2,
          workerCount: 2,
          traysPerBatch: 2,
          piecesPerTray: 12,
          ovenTrays: 4,
          rackTrays: 6,
          loadWindow: 2,
          stage: 5,
          portion: 6,
          loadSeconds: 45,
          bake: 15,
          unloadSeconds: 45,
          cool: 10,
          demould: 5,
          finishCooling: 5,
          pack: 5,
          horizonMinutes: 120,
          outageStart: 10,
          outageEnd: 30,
        },
      },
    },
  );
  expect(legacyRes.status, JSON.stringify(legacyRes.body)).toBe(200);
  if (
    !isRecord(legacyRes.body) ||
    !isRecord(legacyRes.body.summary) ||
    typeof legacyRes.body.summary.scenarioId !== "string"
  ) {
    throw new Error("Expected imported scenario summary");
  }
  const importedSweep = await send(
    `${base}/kitchen/scenarios/${legacyRes.body.summary.scenarioId}/sweep`,
    operator.session,
    "POST",
    {
      variants: [
        {
          variantId: "legacy-base",
          label: "Legacy baseline",
          staffCount: null,
          equipmentCapacityOverrides: {},
          demandScalePct: 100,
          walkSpeedPreset: null,
        },
      ],
    },
  );
  expect(importedSweep.status, JSON.stringify(importedSweep.body)).toBe(200);
  expect(
    parseKitchenScenarioSweepResponse(importedSweep.body)?.variants[0]?.status,
  ).toBe("completed");

  // 6. Cross-organisation isolation: another organisation cannot read or sweep.
  const otherBase = controlBase(otherOrg.organisationId);
  const crossLayout = await send(
    `${otherBase}/kitchen/floor-layouts/${LAYOUT_ID}`,
    otherOrg.author.session,
    "GET",
  );
  expect(crossLayout.status).toBe(404);
  const crossSweep = await send(
    `${otherBase}/kitchen/scenarios/${SCENARIO_ID}/sweep`,
    otherOrg.author.session,
    "POST",
    { variants: [sixVariants[0]] },
  );
  expect(crossSweep.status).toBe(404);

  // 7. Editable world/demand in compileDraft & equipment claims in applyWorkflowChanges.
  const latteDoc = importScenario(
    await compileLatte({ revision: 1, milkG: 180 }),
    {
      title: "Latte",
      recipe: "latte",
    },
  );
  const steamWand = latteDoc.world.resources.find((r) => r.kind === "capacity");
  if (steamWand === undefined) {
    throw new Error("Expected capacity equipment resource in latte scenario");
  }
  const withClaim = applyWorkflowChanges(latteDoc, [
    {
      kind: "add_step",
      workflow: latteDoc.workflows[0]!.id,
      step: "wipe-wand",
      label: "Wipe steam wand",
      stepKind: "work",
      seconds: 10,
      claims: [{ resource: String(steamWand.id), units: 1 }],
    },
  ]);
  expect(withClaim.kind).toBe("ready");
  if (withClaim.kind === "ready") {
    const compiledDraft = await compileDraft(latteDoc, withClaim.snapshot, {
      demand: latteDoc.demand,
    });
    expect(
      compiledDraft.kind,
      compiledDraft.kind === "refused"
        ? JSON.stringify(compiledDraft.problems)
        : undefined,
    ).toBe("ready");
    if (compiledDraft.kind === "ready") {
      const wipeTask = compiledDraft.scenario.workflows[0]?.tasks.find(
        (t) => String(t.key) === "wipe-wand",
      );
      expect(wipeTask?.claims.map((c) => String(c.resource))).toContain(
        String(steamWand.id),
      );
    }
  }

  // 8. Sous Chef Phase 2 tools: a read of the layout, a save of the layout
  // that waits on one card of the person who asked, and a headless sweep.
  await chatThrough(fixture, owner, "READLAYOUT");
  expect(toolValue(lastOutput(journey, "READLAYOUT"))).toMatchObject({
    ok: true,
    summary: { layoutId: LAYOUT_ID, currentRevision: 1 },
  });

  const setChat = await chatThrough(fixture, owner, "SETLAYOUT");
  expect(lastOutput(journey, "SETLAYOUT")).toContain("operation_staged");
  // Nothing changed yet. The card names the layout with its title before
  // and after, in a value: a title is text of a person.
  expect(await layoutSummary(fixture, viewer, LAYOUT_ID)).toMatchObject({
    currentRevision: 1,
  });
  const [layoutCard, ...otherLayoutCards] = await waitingOperations(
    fixture,
    owner,
  );
  expect(otherLayoutCards).toEqual([]);
  expect(layoutCard).toMatchObject({
    operation: "kitchen_floor_layout.save",
    level: 2,
    facts: [
      {
        label: { en: "Floor layout" },
        before: "Atelier 6m x 4m Kitchen",
        after: "Atelier 6m x 4m Kitchen (rev 2)",
        written: true,
      },
      { label: { en: "Room" }, before: "6 m × 4 m", after: "6 m × 4 m" },
      { label: { en: "Equipment" }, before: "5", after: "5" },
    ],
  });
  // An operator did not ask, so an operator cannot answer the card.
  expect(await waitingOperations(fixture, operator)).toEqual([]);
  expect((await allowWaitingOperation(fixture, owner, setChat)).status).toBe(
    200,
  );
  expect(await layoutSummary(fixture, viewer, LAYOUT_ID)).toMatchObject({
    currentRevision: 2,
    title: "Atelier 6m x 4m Kitchen (rev 2)",
  });

  await chatThrough(fixture, owner, "SWEEPSCENARIO");
  const agentSweep = toolValue(lastOutput(journey, "SWEEPSCENARIO"));
  expect(agentSweep).toMatchObject({
    ok: true,
    scenarioId: SCENARIO_ID,
  });
  expect(Array.isArray(agentSweep.variants) && agentSweep.variants.length).toBe(
    2,
  );

  // 9. Delete a floor layout. The layout that the scenario uses stays, with
  // the scenario's name; a viewer and a stale revision are refused; an
  // operator deletes a spare layout, which no read finds again and no reach
  // check can name; Sous Chef deletes another one for the owner.
  const layoutPath = (layoutId: string) =>
    `${base}/kitchen/floor-layouts/${layoutId}`;
  const inUse = await deleteLayout(fixture, operator, LAYOUT_ID, 2);
  expect(inUse.status, JSON.stringify(inUse.body)).toBe(409);
  expect(inUse.body).toMatchObject({ error: "floor_layout_in_use" });
  expect(JSON.stringify(inUse.body)).toContain(scenarioDoc.title as string);
  for (const layoutId of [SPARE_LAYOUT_ID, AGENT_LAYOUT_ID]) {
    const saved = await saveLayout(fixture, operator, {
      ...makeCustomLayout(`Floor ${layoutId}`),
      layoutId,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
  }
  const viewerDelete = await deleteLayout(fixture, viewer, SPARE_LAYOUT_ID, 1);
  expect(viewerDelete.status).toBe(404);
  expect(viewerDelete.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const staleDelete = await deleteLayout(fixture, operator, SPARE_LAYOUT_ID, 2);
  expect(staleDelete.status).toBe(409);
  expect(staleDelete.body).toMatchObject({ error: "floor_layout_stale" });
  const deleted = await deleteLayout(fixture, operator, SPARE_LAYOUT_ID, 1);
  expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
  expect(deleted.body).toMatchObject({
    outcome: { layoutId: SPARE_LAYOUT_ID, deleted: true },
  });
  const goneRead = await send(
    layoutPath(SPARE_LAYOUT_ID),
    viewer.session,
    "GET",
  );
  expect(goneRead.status).toBe(404);
  // A second delete finds no layout, and says that it deleted nothing.
  const againDelete = await deleteLayout(fixture, operator, SPARE_LAYOUT_ID, 1);
  expect(againDelete.status, JSON.stringify(againDelete.body)).toBe(200);
  expect(againDelete.body).toMatchObject({
    outcome: { layoutId: SPARE_LAYOUT_ID, deleted: false },
  });
  const reachOfGone = await send(
    `${base}/kitchen/simulation-jobs`,
    operator.session,
    "POST",
    { target: { kind: "layout", layoutId: SPARE_LAYOUT_ID } },
  );
  expect(reachOfGone.status, JSON.stringify(reachOfGone.body)).not.toBe(200);
  expect(JSON.stringify(reachOfGone.body)).toContain(
    "simulation_target_not_found",
  );

  // The owner granted kitchen.scenario.edit at step 8, so the chat asks for
  // no permission. The delete waits on a card that names the layout, and the
  // layout stays until the owner answers.
  const deleteChat = await chatDirect(fixture, owner, "DELETELAYOUT");
  expect(lastOutput(journey, "DELETELAYOUT")).toContain("operation_staged");
  expect(await waitingOperations(fixture, owner)).toMatchObject([
    {
      operation: "kitchen_floor_layout.delete",
      level: 2,
      facts: [
        {
          label: { en: "Floor layout" },
          before: `Floor ${AGENT_LAYOUT_ID}`,
          after: null,
          written: true,
        },
        { label: { en: "Room" }, before: "6 m × 4 m", after: null },
      ],
    },
  ]);
  expect(
    (await send(layoutPath(AGENT_LAYOUT_ID), viewer.session, "GET")).status,
  ).toBe(200);
  expect((await allowWaitingOperation(fixture, owner, deleteChat)).status).toBe(
    200,
  );
  const remaining = parseKitchenFloorLayoutListResponse(
    (await send(`${base}/kitchen/floor-layouts`, viewer.session, "GET")).body,
  );
  // The scenario's layout and the layout of the imported legacy scenario stay.
  const remainingIds =
    remaining?.layouts.map((layout) => layout.layoutId) ?? [];
  expect(remainingIds).toContain(LAYOUT_ID);
  expect(remainingIds).toHaveLength(2);
  expect(remainingIds).not.toContain(SPARE_LAYOUT_ID);
  expect(remainingIds).not.toContain(AGENT_LAYOUT_ID);

  // 9b. Scenario revision history & append-only restore. Save revision 2 with
  // a parallel glaze branch + inspect gate on the updated layout digest, verify
  // GET /revisions lists [v2, v1] with workflow summaries, verify operator /
  // stale / missing-revision refusals, then restore v1 as v3 (automatically
  // refreshing floorLayoutDigest to the current layout rev 2).
  const scenarioPath = `${base}/kitchen/scenarios/${SCENARIO_ID}`;
  const currentLayoutDigest = (await layoutSummary(fixture, viewer, LAYOUT_ID))
    .currentDigest;
  const scenarioV2Doc = {
    ...makeCustomScenario(currentLayoutDigest),
    title: "Cardamom croissant — parallel glaze",
    staff: [
      {
        workerId: "baker-1",
        label: "Head Baker",
        initialStationId: "mixer-1",
        shiftStartMinute: 360,
        shiftEndMinute: 840,
        hourlyRateMinor: 1600,
      },
      {
        workerId: "baker-2",
        label: "Pastry Finisher",
        initialStationId: "bench-1",
        shiftStartMinute: 360,
        shiftEndMinute: 840,
        hourlyRateMinor: 1450,
      },
    ],
    workflows: [
      {
        workflowId: "cardamom-croissant",
        productId: "cardamom-croissant",
        productName: "Cardamom croissant",
        commerceInventoryItemId: null,
        batchYieldPieces: 12,
        outputDestinationId: "croissant-counter",
        outputDestinationRole: "serving",
        steps: [
          {
            stepKey: "mix-dough",
            label: "Mix cardamom dough",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: 360,
            equipmentIds: ["mixer-1"],
            stationId: "mixer-1",
            workerIds: ["baker-1"],
            prerequisites: [],
          },
          {
            stepKey: "shape-trays",
            label: "Laminate and shape",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: 420,
            equipmentIds: ["bench-1"],
            stationId: "bench-1",
            workerIds: ["baker-1"],
            prerequisites: ["mix-dough"],
          },
          {
            stepKey: "bake-oven",
            label: "Bake in deck oven",
            kind: "wait",
            semanticRole: "bake",
            durationSeconds: 900,
            equipmentIds: ["oven-1"],
            stationId: "oven-1",
            workerIds: [],
            prerequisites: ["shape-trays"],
          },
          {
            stepKey: "warm-glaze",
            label: "Warm cardamom glaze",
            kind: "work",
            semanticRole: "prep",
            durationSeconds: 300,
            equipmentIds: ["bench-1"],
            stationId: "bench-1",
            workerIds: ["baker-2"],
            prerequisites: ["shape-trays"],
          },
          {
            stepKey: "inspect-crust",
            label: "Inspect crust",
            kind: "inspect",
            semanticRole: "inspect",
            durationSeconds: 120,
            equipmentIds: [],
            stationId: "oven-1",
            workerIds: [],
            prerequisites: ["bake-oven"],
          },
          {
            stepKey: "pack-serve",
            label: "Glaze and tray for counter",
            kind: "work",
            semanticRole: "serve",
            durationSeconds: 240,
            equipmentIds: ["pack-1"],
            stationId: "pack-1",
            workerIds: ["baker-1"],
            prerequisites: ["inspect-crust", "warm-glaze"],
          },
        ],
      },
    ],
  };
  const savedV2 = await saveScenario(fixture, owner, scenarioV2Doc, 1);
  expect(savedV2.status, JSON.stringify(savedV2.body)).toBe(200);
  expect(savedV2.body).toMatchObject({
    outcome: { scenarioId: SCENARIO_ID, revision: 2, changed: true },
  });

  const revisionsRes = await send(
    `${scenarioPath}/revisions`,
    viewer.session,
    "GET",
  );
  expect(revisionsRes.status, JSON.stringify(revisionsRes.body)).toBe(200);
  const parsedRevisions = parseKitchenScenarioRevisionListResponse(
    revisionsRes.body,
  );
  if (parsedRevisions === null) {
    throw new Error("Invalid scenario revisions list response");
  }
  expect(parsedRevisions.currentRevision).toBe(2);
  expect(parsedRevisions.revisions.map((r) => r.revision)).toEqual([2, 1]);
  expect(parsedRevisions.revisions[0]).toMatchObject({
    revision: 2,
    title: "Cardamom croissant — parallel glaze",
    staffCount: 2,
    totalStepCount: 6,
    workflows: [
      {
        workflowId: "cardamom-croissant",
        stepCount: 6,
        // Critical path: 6 + 7 + 15 + 2 + 4 = 34 min (parallel glaze is 5 min).
        criticalPathMinutes: 34,
      },
    ],
  });
  expect(parsedRevisions.revisions[1]).toMatchObject({
    revision: 1,
    staffCount: 1,
    totalStepCount: 4,
    workflows: [
      {
        workflowId: "cardamom-croissant",
        stepCount: 4,
        // 6 + 7 + 15 + 4 = 32 min.
        criticalPathMinutes: 32,
      },
    ],
  });

  // Operator cannot restore revisions (admin only).
  const operatorRestore = await restoreScenario(
    fixture,
    operator,
    SCENARIO_ID,
    1,
    2,
  );
  expect(operatorRestore.status).toBe(404);
  expect(operatorRestore.body).toMatchObject({
    error: "organisation_role_insufficient",
  });

  // Stale expectedRevision returns 409.
  const staleRestore = await restoreScenario(
    fixture,
    owner,
    SCENARIO_ID,
    1,
    99,
  );
  expect(staleRestore.status).toBe(409);
  expect(staleRestore.body).toMatchObject({ error: "customer_scenario_stale" });

  // Unknown target revision returns 404.
  const missingRestore = await restoreScenario(
    fixture,
    owner,
    SCENARIO_ID,
    99,
    2,
  );
  expect(missingRestore.status).toBe(404);
  expect(missingRestore.body).toMatchObject({
    error: "customer_scenario_not_found",
  });

  // Valid restore of v1 appends v3 and refreshes floorLayoutDigest to rev 2.
  const restoredV3 = await restoreScenario(fixture, owner, SCENARIO_ID, 1, 2);
  expect(restoredV3.status, JSON.stringify(restoredV3.body)).toBe(200);
  expect(restoredV3.body).toMatchObject({
    outcome: {
      scenarioId: SCENARIO_ID,
      revision: 3,
      replaced: 2,
      changed: true,
    },
  });
  const readScenario = async () =>
    (await send(scenarioPath, viewer.session, "GET")).body;
  expect(await readScenario()).toMatchObject({
    summary: {
      scenarioId: SCENARIO_ID,
      currentRevision: 3,
      title: "Cardamom croissant morning rush",
    },
    document: {
      floorLayoutDigest: currentLayoutDigest,
    },
  });
  const revisionsNow = async () =>
    parseKitchenScenarioRevisionListResponse(
      (await send(`${scenarioPath}/revisions`, viewer.session, "GET")).body,
    )?.revisions.map((r) => r.revision);
  expect(await revisionsNow()).toEqual([3, 2, 1]);

  // The same restore again finds the content there, and adds no version.
  const restoredAgain = await restoreScenario(
    fixture,
    owner,
    SCENARIO_ID,
    1,
    3,
  );
  expect(restoredAgain.body).toMatchObject({
    outcome: { revision: 3, changed: false },
  });
  expect(await revisionsNow()).toEqual([3, 2, 1]);

  // The undo of the restore is the restore of the version of before: the
  // scenario has the content of version 2 again, as version 4.
  const undone = await restoreScenario(fixture, owner, SCENARIO_ID, 2, null);
  expect(undone.body).toMatchObject({
    outcome: { revision: 4, replaced: 3, changed: true },
  });
  expect(await readScenario()).toMatchObject({
    summary: {
      currentRevision: 4,
      title: "Cardamom croissant — parallel glaze",
    },
  });
  expect(await revisionsNow()).toEqual([4, 3, 2, 1]);

  // Sous Chef restores version 1 for the owner. A restore waits for nobody:
  // it runs at once, and the answer names the step that takes it back.
  await chatDirect(fixture, owner, "RESTORE");
  expect(toolValue(lastOutput(journey, "RESTORE"))).toMatchObject({
    kind: "operation_done",
    outcome: { scenarioId: SCENARIO_ID, revision: 5, replaced: 4 },
    undo: {
      tool: "kitchen_scenario_restore",
      input: { scenarioId: SCENARIO_ID, version: 4, expectedRevision: null },
    },
  });
  expect(await waitingOperations(fixture, owner)).toEqual([]);
  expect(await readScenario()).toMatchObject({
    summary: {
      currentRevision: 5,
      title: "Cardamom croissant morning rush",
    },
  });

  // 10. Delete a customer scenario. Operators cannot delete scenarios (admin
  // only); stale revisions return 409; an admin deletes at the matching
  // revision, after which GET and repeat DELETE return 404 and the layout it
  // referenced can now be deleted too.
  const operatorDeleteScenario = await deleteScenario(
    fixture,
    operator,
    SCENARIO_ID,
    5,
  );
  expect(operatorDeleteScenario.status).toBe(404);
  expect(operatorDeleteScenario.body).toMatchObject({
    error: "organisation_role_insufficient",
  });
  const staleDeleteScenario = await deleteScenario(
    fixture,
    owner,
    SCENARIO_ID,
    99,
  );
  expect(staleDeleteScenario.status).toBe(409);
  expect(staleDeleteScenario.body).toMatchObject({
    error: "customer_scenario_stale",
  });
  const deletedScenario = await deleteScenario(fixture, owner, SCENARIO_ID, 5);
  expect(deletedScenario.status, JSON.stringify(deletedScenario.body)).toBe(
    200,
  );
  expect(deletedScenario.body).toMatchObject({
    outcome: { scenarioId: SCENARIO_ID, deleted: true },
  });
  const goneScenario = await send(scenarioPath, viewer.session, "GET");
  expect(goneScenario.status).toBe(404);
  const againDeleteScenario = await deleteScenario(
    fixture,
    owner,
    SCENARIO_ID,
    1,
  );
  expect(againDeleteScenario.body).toMatchObject({
    outcome: { scenarioId: SCENARIO_ID, deleted: false },
  });
  // The layout that the scenario used can go now.
  const freed = await deleteLayout(fixture, operator, LAYOUT_ID, 2);
  expect(freed.body).toMatchObject({
    outcome: { layoutId: LAYOUT_ID, deleted: true },
  });

  await writeArtifact("plan-107/phase-2-custom-floor-sweep.json", {
    layoutId: LAYOUT_ID,
    scenarioId: SCENARIO_ID,
    sixVariantSweep: swept,
    legacyImportSummary: legacyRes.body.summary,
    agentSweep,
    deletes: {
      inUse: inUse.body,
      operator: deleted.body,
      reachOfGone: reachOfGone.body,
      scenario: deletedScenario.body,
    },
  });
}
