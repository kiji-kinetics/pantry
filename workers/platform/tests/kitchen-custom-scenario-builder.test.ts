import { describe, expect, it } from "vitest";
import { parseFloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import { importScenario } from "@kiji-kinetics/bakery-workflow";
import {
  applySweepVariantToScenario,
  compileCustomerScenario,
} from "@kiji-kinetics/production-simulation/customer-scenario-compiler";
import { compileLatte } from "@kiji-kinetics/production-simulation/recipes/bakery/latte";
import {
  applyStepType,
  buildCustomerScenarioDocument,
  computeWorkflowDagMetrics,
  defaultCustomScenarioDraft,
  defaultStandardSteps,
  draftFromCustomerScenario,
  makeNextStepKey,
  minutesToTimeString,
  reconcileDraftWithLayout,
  resolveDraftStaffWorkerIds,
  slugifyScenarioId,
  stepTypeFromStep,
  stepsFromBakeryWorkflowDocument,
  timeStringToMinutes,
  wouldStepPrerequisiteCycle,
} from "../../../areas/kitchen/ui/features/workflow-simulator/docks/custom-scenario-builder";

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);

function makeLayout(
  layoutId: string,
  equipment: readonly Record<string, unknown>[],
) {
  const parsed = parseFloorLayoutDocument({
    schema: "floor_layout.v1",
    layoutId,
    locationId: "loc_tokyo_main",
    title: `Layout ${layoutId}`,
    templateRoomId: null,
    widthMeters: 8,
    depthMeters: 5,
    ceilingHeightMeters: 2.8,
    polygon: null,
    zones: [
      {
        id: "main-kitchen",
        label: "Kitchen",
        kind: "main",
        x0: -4,
        z0: -2.5,
        x1: 4,
        z1: 2.5,
      },
    ],
    walls: [],
    doors: [],
    windows: [],
    equipment,
  });
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

const layoutA = makeLayout("kiji-2deck-room", [
  {
    instanceId: "mixer-1",
    modelId: "station-mixer",
    label: "Hobart Mixer",
    x: -2.5,
    z: 0,
    rotY: 0,
    halfWidth: 0.6,
    halfDepth: 0.4,
    handoffOffset: [0, 0.7],
    capacity: 1,
    ratedKw: 0.75,
  },
  {
    instanceId: "oven-1",
    modelId: "station-oven",
    label: "Maruzen MBCO-5E",
    x: 2.5,
    z: -0.5,
    rotY: 0,
    halfWidth: 0.55,
    halfDepth: 0.45,
    handoffOffset: [0, 0.8],
    capacity: 2,
    ratedKw: 4.2,
  },
  {
    instanceId: "pack-1",
    modelId: "pack",
    label: "Packing Bench",
    x: 0,
    z: 1.5,
    rotY: 0,
    halfWidth: 0.6,
    halfDepth: 0.35,
    handoffOffset: [0, -0.7],
    capacity: 1,
    ratedKw: 0,
  },
]);

const summaryA = {
  layoutId: "kiji-2deck-room",
  locationId: "loc_tokyo_main",
  title: "Kiji 2-Deck Room",
  currentRevision: 2,
  currentDigest: DIGEST_A,
  updatedBy: "owner",
  updatedAt: 1_765_000_000_000,
};

const layoutB = makeLayout("compact-counter", [
  {
    instanceId: "bench-alpha",
    modelId: "stage",
    label: "Prep Bench",
    x: -1.2,
    z: 0,
    rotY: 0,
    halfWidth: 0.5,
    halfDepth: 0.4,
    handoffOffset: [0, 0.6],
    capacity: 1,
    ratedKw: 0,
  },
  {
    instanceId: "deck-beta",
    modelId: "station-oven",
    label: "Deck Oven",
    x: 1.2,
    z: 0,
    rotY: 0,
    halfWidth: 0.5,
    halfDepth: 0.4,
    handoffOffset: [0, 0.6],
    capacity: 2,
    ratedKw: 3.6,
  },
]);

const summaryB = {
  layoutId: "compact-counter",
  locationId: "loc_tokyo_main",
  title: "Compact Counter",
  currentRevision: 1,
  currentDigest: DIGEST_B,
  updatedBy: "owner",
  updatedAt: 1_765_000_000_000,
};

describe("custom-scenario-builder", () => {
  it("builds a default scenario draft that compiles and sweeps cleanly", async () => {
    const draft = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    const built = buildCustomerScenarioDocument(draft, summaryA, layoutA);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.document.floorLayoutDigest).toBe(DIGEST_A);
    expect(built.document.staff).toHaveLength(2);
    expect(built.document.workflows).toHaveLength(2);
    expect(built.document.workflows[0]?.steps.map((s) => s.stepKey)).toEqual([
      "prep",
      "bake",
      "pack",
    ]);

    const compiled = await compileCustomerScenario(built.document, layoutA);
    expect(compiled.ok).toBe(true);

    const swept = applySweepVariantToScenario(built.document, layoutA, {
      variantId: "peak-staff-3",
      label: "Peak (+1 baker)",
      staffCount: 3,
      equipmentCapacityOverrides: {},
      demandScalePct: 150,
      walkSpeedPreset: "brisk",
    });
    const compiledSweep = await compileCustomerScenario(
      swept.scenario,
      swept.layout,
    );
    expect(compiledSweep.ok).toBe(true);
  });

  it("remaps station IDs cleanly across all steps when switching floor layouts", async () => {
    const draft = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    const switched = reconcileDraftWithLayout(draft, layoutB);
    expect(switched.floorLayoutId).toBe("compact-counter");
    expect(switched.staff[0]?.initialStationId).toBe("bench-alpha");
    expect(switched.workflows[0]?.steps[1]?.stationId).toBe("deck-beta");

    const built = buildCustomerScenarioDocument(switched, summaryB, layoutB);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const compiled = await compileCustomerScenario(built.document, layoutB);
    expect(compiled.ok).toBe(true);
  });

  it("supports all four demand modes and deduplicates duplicate names", async () => {
    const base = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    for (const demandKind of [
      "manual",
      "weekday_curve",
      "historical_day",
      "production_plan",
    ] as const) {
      const draft = {
        ...base,
        title: "  !!!  ",
        demandKind,
        staff: [
          { ...base.staff[0]!, label: "Baker" },
          { ...base.staff[1]!, label: "Baker" },
        ],
        workflows: [
          { ...base.workflows[0]!, productName: "Financier" },
          { ...base.workflows[1]!, productName: "Financier" },
        ],
      };
      const built = buildCustomerScenarioDocument(draft, summaryA, layoutA);
      expect(built.ok).toBe(true);
      if (!built.ok) continue;
      expect(built.document.scenarioId).toBe("custom-scenario");
      expect(built.document.staff.map((s) => s.workerId)).toEqual([
        "baker",
        "baker-2",
      ]);
      expect(built.document.workflows.map((w) => w.workflowId)).toEqual([
        "financier",
        "financier-2",
      ]);
      expect(built.document.demand.kind).toBe(demandKind);
      const compiled = await compileCustomerScenario(built.document, layoutA);
      expect(compiled.ok).toBe(true);
    }
  });

  it("rejects empty staff, workflows, arrivals, or steps and parses time strings", () => {
    const base = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    expect(
      buildCustomerScenarioDocument({ ...base, staff: [] }, summaryA, layoutA)
        .ok,
    ).toBe(false);
    expect(
      buildCustomerScenarioDocument(
        { ...base, workflows: [] },
        summaryA,
        layoutA,
      ).ok,
    ).toBe(false);
    expect(
      buildCustomerScenarioDocument(
        { ...base, arrivals: [] },
        summaryA,
        layoutA,
      ).ok,
    ).toBe(false);
    expect(
      buildCustomerScenarioDocument(
        {
          ...base,
          workflows: [{ ...base.workflows[0]!, steps: [] }],
        },
        summaryA,
        layoutA,
      ).ok,
    ).toBe(false);
    expect(slugifyScenarioId("Saturday Rush 150%", "fallback")).toBe(
      "saturday-rush-150",
    );
    expect(minutesToTimeString(390)).toBe("06:30");
    expect(timeStringToMinutes("06:30", 0)).toBe(390);
    expect(timeStringToMinutes("invalid", 360)).toBe(360);
  });

  it("supports multi-step parallel fork/join DAGs, cycle prevention, inspect gates, and worker pinning", async () => {
    const draft = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    const workerIds = resolveDraftStaffWorkerIds(draft.staff);
    const headBakerId = workerIds.get("staff-1")!;
    const ovenOpId = workerIds.get("staff-2")!;

    const baseStep = {
      stepKey: "laminate",
      label: "Laminate & shape",
      kind: "work" as const,
      semanticRole: "prep" as const,
      minutes: 15,
      stationId: "mixer-1",
      workerIds: [headBakerId],
      prerequisites: [],
    };
    const proofStep = applyStepType(
      {
        ...baseStep,
        stepKey: "proof",
        label: "Proof",
        minutes: 45,
        stationId: "pack-1",
        prerequisites: ["laminate"],
      },
      "timer",
    );
    const bakeStep = applyStepType(
      {
        ...baseStep,
        stepKey: "deck-bake",
        label: "Deck bake",
        minutes: 20,
        stationId: "oven-1",
        prerequisites: ["proof"],
      },
      "timer",
    );
    const glazeStep = {
      stepKey: "warm-glaze",
      label: "Warm glaze",
      kind: "work" as const,
      semanticRole: "prep" as const,
      minutes: 6,
      stationId: "mixer-1",
      workerIds: [ovenOpId],
      prerequisites: ["proof"],
    };
    const inspectStep = applyStepType(
      {
        ...baseStep,
        stepKey: "inspect-crust",
        label: "Inspect crust",
        minutes: 3,
        stationId: "oven-1",
        prerequisites: ["deck-bake"],
      },
      "check",
    );
    const joinStep = {
      stepKey: "cool-pack",
      label: "Cool & pack",
      kind: "work" as const,
      semanticRole: "pack" as const,
      minutes: 10,
      stationId: "pack-1",
      workerIds: [],
      prerequisites: ["inspect-crust", "warm-glaze"],
    };

    const steps = [
      baseStep,
      proofStep,
      bakeStep,
      glazeStep,
      inspectStep,
      joinStep,
    ];

    expect(stepTypeFromStep(baseStep)).toBe("hands_on");
    expect(stepTypeFromStep(proofStep)).toBe("timer");
    expect(stepTypeFromStep(inspectStep)).toBe("check");
    expect(proofStep.workerIds).toEqual([]);
    expect(inspectStep.workerIds).toEqual([]);

    const metrics = computeWorkflowDagMetrics(steps);
    expect(metrics.hasCycle).toBe(false);
    // Critical path: laminate(15) -> proof(45) -> deck-bake(20) -> inspect-crust(3) -> cool-pack(10) = 93 min
    // Parallel branch warm-glaze(6) finishes at 66 min < 83 min.
    expect(metrics.criticalPathMinutes).toBe(93);
    expect(metrics.handsOnMinutes).toBe(31);
    expect(metrics.timerMinutes).toBe(65);
    expect(metrics.checkMinutes).toBe(3);
    expect(metrics.depthByKey.get("deck-bake")).toBe(2);
    expect(metrics.depthByKey.get("warm-glaze")).toBe(2);
    expect(metrics.depthByKey.get("cool-pack")).toBe(4);

    // Cycle prevention: laminate cannot depend on itself or any downstream step.
    expect(wouldStepPrerequisiteCycle(steps, "laminate", "laminate")).toBe(
      true,
    );
    expect(wouldStepPrerequisiteCycle(steps, "laminate", "cool-pack")).toBe(
      true,
    );
    expect(wouldStepPrerequisiteCycle(steps, "proof", "inspect-crust")).toBe(
      true,
    );
    // Valid parallel dependency: warm-glaze could depend on deck-bake without cycling.
    expect(wouldStepPrerequisiteCycle(steps, "warm-glaze", "deck-bake")).toBe(
      false,
    );

    // Unique step key generation never collides.
    expect(makeNextStepKey(steps, "Deck bake")).toBe("deck-bake-2");

    // Cyclic workflow is rejected at build time.
    const cyclicDraft = {
      ...draft,
      workflows: [
        {
          ...draft.workflows[0]!,
          steps: [
            { ...baseStep, prerequisites: ["cool-pack"] },
            ...steps.slice(1),
          ],
        },
      ],
    };
    expect(
      buildCustomerScenarioDocument(cyclicDraft, summaryA, layoutA).ok,
    ).toBe(false);

    // Acyclic parallel DAG builds, enforces inspect equipmentIds: [], and compiles cleanly.
    const dagDraft = {
      ...draft,
      workflows: [{ ...draft.workflows[0]!, steps }, draft.workflows[1]!],
    };
    const built = buildCustomerScenarioDocument(
      dagDraft,
      summaryA,
      layoutA,
      "saturday-croissant-dag",
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const compiledInspect = built.document.workflows[0]?.steps.find(
      (s) => s.stepKey === "inspect-crust",
    );
    expect(compiledInspect?.equipmentIds).toEqual([]);
    expect(compiledInspect?.workerIds).toEqual([]);
    const compiled = await compileCustomerScenario(built.document, layoutA);
    expect(compiled).toMatchObject({ ok: true });

    // Round-trip hydration preserves all 6 steps, prerequisites, and pinned workers.
    const hydrated = draftFromCustomerScenario(
      built.document,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    expect(hydrated.workflows[0]?.steps.map((s) => s.stepKey)).toEqual([
      "laminate",
      "proof",
      "deck-bake",
      "warm-glaze",
      "inspect-crust",
      "cool-pack",
    ]);
    expect(hydrated.workflows[0]?.steps[5]?.prerequisites).toEqual([
      "inspect-crust",
      "warm-glaze",
    ]);
    expect(hydrated.workflows[0]?.steps[0]?.workerIds).toEqual([headBakerId]);

    // Switching floor layout remaps every custom step station and still compiles cleanly.
    const switched = reconcileDraftWithLayout(hydrated, layoutB);
    const rebuiltOnB = buildCustomerScenarioDocument(
      switched,
      summaryB,
      layoutB,
      built.document.scenarioId,
    );
    expect(rebuiltOnB.ok).toBe(true);
    if (!rebuiltOnB.ok) return;
    expect(rebuiltOnB.document.floorLayoutDigest).toBe(DIGEST_B);
    const compiledB = await compileCustomerScenario(
      rebuiltOnB.document,
      layoutB,
    );
    expect(compiledB).toMatchObject({ ok: true });

    // Resetting to 3 basic steps returns a valid 3-step chain.
    const resetSteps = defaultStandardSteps(layoutA, "Morning financier");
    expect(resetSteps.map((s) => s.stepKey)).toEqual(["prep", "bake", "pack"]);
  });

  it("duplicates a scenario with a new scenarioId while preserving custom steps", async () => {
    const initial = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    const created = buildCustomerScenarioDocument(
      initial,
      summaryA,
      layoutA,
      "weekend-baseline",
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const hydrated = draftFromCustomerScenario(
      created.document,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    const copyDraft = {
      ...hydrated,
      title: `${hydrated.title} (copy)`,
    };
    const copyId = slugifyScenarioId(copyDraft.title, "custom-scenario");
    expect(copyId).not.toBe(created.document.scenarioId);

    const duplicated = buildCustomerScenarioDocument(
      copyDraft,
      summaryA,
      layoutA,
      copyId,
    );
    expect(duplicated.ok).toBe(true);
    if (!duplicated.ok) return;
    expect(duplicated.document.scenarioId).toBe(copyId);
    expect(duplicated.document.staff).toEqual(created.document.staff);
    expect(duplicated.document.workflows).toEqual(created.document.workflows);
    const compiled = await compileCustomerScenario(
      duplicated.document,
      layoutA,
    );
    expect(compiled).toMatchObject({ ok: true });
  });

  it("imports a Plan 84 Workflow Canvas document into floor-mapped DAG steps that compile cleanly", async () => {
    const latteDoc = importScenario(
      await compileLatte({ revision: 1, milkG: 180 }),
      {
        title: "Caffe Latte",
        recipe: "latte",
      },
    );
    const importedSteps = stepsFromBakeryWorkflowDocument(latteDoc, layoutB);
    expect(importedSteps.length).toBeGreaterThanOrEqual(2);
    const metrics = computeWorkflowDagMetrics(importedSteps);
    expect(metrics.hasCycle).toBe(false);
    expect(metrics.criticalPathMinutes).toBeGreaterThan(0);

    // Every imported step station maps onto layoutB's actual equipment IDs.
    const validIds = new Set(layoutB.equipment.map((eq) => eq.instanceId));
    for (const step of importedSteps) {
      expect(validIds.has(step.stationId)).toBe(true);
    }

    // Putting the imported steps into a custom scenario compiles & admits cleanly on layoutB.
    const draft = defaultCustomScenarioDraft(
      summaryB,
      layoutB,
      "Asia/Tokyo",
      "2026-12-10",
    );
    const withImported = {
      ...draft,
      workflows: [
        {
          ...draft.workflows[0]!,
          productName: latteDoc.title,
          steps: importedSteps,
        },
      ],
      arrivals: [
        { key: "arr-1", workflowKey: "wf-1", offsetMinutes: 0, batches: 2 },
      ],
    };
    const built = buildCustomerScenarioDocument(
      withImported,
      summaryB,
      layoutB,
      "latte-imported",
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const compiled = await compileCustomerScenario(built.document, layoutB);
    expect(compiled).toMatchObject({ ok: true });
  });
});
