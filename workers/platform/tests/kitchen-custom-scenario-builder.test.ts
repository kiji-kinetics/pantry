import { describe, expect, it } from "vitest";
import { parseFloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import {
  applySweepVariantToScenario,
  compileCustomerScenario,
} from "@kiji-kinetics/production-simulation/customer-scenario-compiler";
import {
  buildCustomerScenarioDocument,
  defaultCustomScenarioDraft,
  draftFromCustomerScenario,
  isCustomMultiStepWorkflow,
  minutesToTimeString,
  reconcileDraftWithLayout,
  slugifyScenarioId,
  timeStringToMinutes,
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

  it("remaps station IDs cleanly when switching floor layouts", async () => {
    const draft = defaultCustomScenarioDraft(
      summaryA,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    const switched = reconcileDraftWithLayout(draft, layoutB);
    expect(switched.floorLayoutId).toBe("compact-counter");
    expect(switched.staff[0]?.initialStationId).toBe("bench-alpha");
    expect(switched.workflows[0]?.bakeEquipmentId).toBe("deck-beta");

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

  it("rejects empty staff, workflows, or arrivals and parses time strings", () => {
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
    expect(slugifyScenarioId("Saturday Rush 150%", "fallback")).toBe(
      "saturday-rush-150",
    );
    expect(minutesToTimeString(390)).toBe("06:30");
    expect(timeStringToMinutes("06:30", 0)).toBe(390);
    expect(timeStringToMinutes("invalid", 360)).toBe(360);
  });

  it("hydrates an existing scenario for editing and preserves custom multi-step workflows", async () => {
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
      "saturday-rush-existing",
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Simulate a Sous Chef-authored 4-step workflow with an inspect gate and pinned worker.
    const withCustomSteps = {
      ...created.document,
      workflows: [
        {
          ...created.document.workflows[0]!,
          steps: [
            {
              stepKey: "mix-batter",
              label: "Mix batter",
              kind: "work" as const,
              semanticRole: "prep" as const,
              durationSeconds: 600,
              equipmentIds: ["mixer-1"],
              stationId: "mixer-1",
              workerIds: [created.document.staff[0]!.workerId],
              prerequisites: [],
            },
            {
              stepKey: "bake-trays",
              label: "Bake trays",
              kind: "wait" as const,
              semanticRole: "bake" as const,
              durationSeconds: 1200,
              equipmentIds: ["oven-1"],
              stationId: "oven-1",
              workerIds: [],
              prerequisites: ["mix-batter"],
            },
            {
              stepKey: "inspect-crust",
              label: "Inspect crust",
              kind: "inspect" as const,
              semanticRole: "inspect" as const,
              durationSeconds: 120,
              equipmentIds: [],
              stationId: "oven-1",
              workerIds: [],
              prerequisites: ["bake-trays"],
            },
            {
              stepKey: "box-order",
              label: "Box order",
              kind: "work" as const,
              semanticRole: "pack" as const,
              durationSeconds: 300,
              equipmentIds: ["pack-1"],
              stationId: "pack-1",
              workerIds: [],
              prerequisites: ["inspect-crust"],
            },
          ],
        },
        created.document.workflows[1]!,
      ],
    };

    const hydrated = draftFromCustomerScenario(
      withCustomSteps,
      layoutA,
      "Asia/Tokyo",
      "2026-12-06",
    );
    expect(hydrated.title).toBe(withCustomSteps.title);
    expect(isCustomMultiStepWorkflow(hydrated.workflows[0]!)).toBe(true);
    expect(isCustomMultiStepWorkflow(hydrated.workflows[1]!)).toBe(false);

    // Editing title & demand scale without touching workflow steps keeps all 4 custom steps.
    const edited = {
      ...hydrated,
      title: "Saturday Rush Revised",
      demandScalePct: 125,
    };
    const rebuilt = buildCustomerScenarioDocument(
      edited,
      summaryA,
      layoutA,
      withCustomSteps.scenarioId,
    );
    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(rebuilt.document.scenarioId).toBe("saturday-rush-existing");
    expect(rebuilt.document.workflows[0]?.steps.map((s) => s.stepKey)).toEqual([
      "mix-batter",
      "bake-trays",
      "inspect-crust",
      "box-order",
    ]);
    const compiled = await compileCustomerScenario(rebuilt.document, layoutA);
    expect(compiled).toMatchObject({ ok: true });

    // Switching floor layout remaps custom step stations and still compiles cleanly.
    const switched = reconcileDraftWithLayout(edited, layoutB);
    const rebuiltOnB = buildCustomerScenarioDocument(
      switched,
      summaryB,
      layoutB,
      withCustomSteps.scenarioId,
    );
    expect(rebuiltOnB.ok).toBe(true);
    if (!rebuiltOnB.ok) return;
    expect(rebuiltOnB.document.floorLayoutDigest).toBe(DIGEST_B);
    const compiledB = await compileCustomerScenario(
      rebuiltOnB.document,
      layoutB,
    );
    expect(compiledB).toMatchObject({ ok: true });

    // Explicitly editing step timings switches to the standard 3-step DAG.
    const stepEdited = {
      ...edited,
      workflows: [
        { ...edited.workflows[0]!, bakeMinutes: 25, stepsEdited: true },
        edited.workflows[1]!,
      ],
    };
    expect(isCustomMultiStepWorkflow(stepEdited.workflows[0]!)).toBe(false);
    const rebuiltStandard = buildCustomerScenarioDocument(
      stepEdited,
      summaryA,
      layoutA,
      withCustomSteps.scenarioId,
    );
    expect(rebuiltStandard.ok).toBe(true);
    if (!rebuiltStandard.ok) return;
    expect(
      rebuiltStandard.document.workflows[0]?.steps.map((s) => s.stepKey),
    ).toEqual(["prep", "bake", "pack"]);
    expect(
      rebuiltStandard.document.workflows[0]?.steps[1]?.durationSeconds,
    ).toBe(1500);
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
});
