import {
  parseCustomerScenarioDocument,
  type CustomerScenarioDocument,
} from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import type { FloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import type { KitchenFloorLayoutSummary } from "@kiji-kinetics/kitchen-control-api";

export type CustomScenarioDemandKind =
  "manual" | "weekday_curve" | "historical_day" | "production_plan";

export type WalkSpeedPreset = "standard" | "brisk" | "congested-aisle";

export type DraftStaffRow = Readonly<{
  key: string;
  existingWorkerId?: string;
  label: string;
  initialStationId: string;
  shiftStartMinute: number;
  shiftEndMinute: number;
  hourlyRateMinor: number | null;
}>;

type ScenarioStepDocument =
  CustomerScenarioDocument["workflows"][number]["steps"][number];

export type DraftWorkflowRow = Readonly<{
  key: string;
  existingWorkflowId?: string;
  existingProductId?: string;
  preservedSteps?: readonly ScenarioStepDocument[];
  stepsEdited?: boolean;
  productName: string;
  commerceInventoryItemId: string | null;
  batchYieldPieces: number;
  outputDestinationRole: "serving" | "packed";
  prepMinutes: number;
  bakeMinutes: number;
  packMinutes: number;
  prepEquipmentId: string;
  bakeEquipmentId: string;
  packEquipmentId: string;
}>;

export type DraftArrivalRow = Readonly<{
  key: string;
  workflowKey: string;
  offsetMinutes: number;
  batches: number;
}>;

export type CustomScenarioFormDraft = Readonly<{
  title: string;
  note: string;
  floorLayoutId: string;
  shiftStartMinute: number;
  shiftHorizonSeconds: number;
  walkSpeedPreset: WalkSpeedPreset;
  staff: readonly DraftStaffRow[];
  workflows: readonly DraftWorkflowRow[];
  demandKind: CustomScenarioDemandKind;
  timeZone: string;
  localDate: string;
  targetWeekday: number;
  lookbackDays: number;
  demandScalePct: number;
  includeUncensoredDemand: boolean;
  arrivals: readonly DraftArrivalRow[];
  rejectRatePct: number;
  shelfWastePct: number;
  orderSlaMinutes: number;
  electricityRateMinorPerKwh: number | null;
  seed: number;
}>;

type LayoutEquipmentRoles = Readonly<{
  prepId: string;
  bakeId: string;
  packId: string;
  firstId: string;
}>;

export function slugifyScenarioId(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 110);
  return cleaned.length > 0 && /^[a-z0-9]/u.test(cleaned) ? cleaned : fallback;
}

function uniqueSlug(base: string, used: Set<string>, fallback: string): string {
  const root = slugifyScenarioId(base, fallback);
  if (!used.has(root)) {
    used.add(root);
    return root;
  }
  let suffix = 2;
  while (used.has(`${root.slice(0, 118)}-${suffix}`)) {
    suffix += 1;
  }
  const next = `${root.slice(0, 118)}-${suffix}`;
  used.add(next);
  return next;
}

export function minutesToTimeString(minutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(minutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

export function timeStringToMinutes(
  value: string,
  fallback: number,
  max = 1439,
): number {
  const match = /^(\d{1,2}):(\d{2})$/u.exec(value.trim());
  if (match === null) return fallback;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || mm > 59) {
    return fallback;
  }
  const total = hh * 60 + mm;
  if (total < 0 || total > max) return fallback;
  return total;
}

export function pickEquipmentRoles(
  layout: FloorLayoutDocument,
): LayoutEquipmentRoles {
  const items = layout.equipment;
  const firstId = items[0]?.instanceId ?? "station-1";
  const lastId = items[items.length - 1]?.instanceId ?? firstId;
  const findByPattern = (pattern: RegExp, fallback: string): string =>
    items.find(
      (eq) =>
        pattern.test(eq.instanceId) ||
        pattern.test(eq.modelId) ||
        pattern.test(eq.label),
    )?.instanceId ?? fallback;

  return {
    prepId: findByPattern(/mixer|bench|prep|dough|stage/iu, firstId),
    bakeId: findByPattern(/oven|bake|mbco|deck|brew|espresso|hob/iu, firstId),
    packId: findByPattern(/pack|cool|rack|counter|serve|pass/iu, lastId),
    firstId,
  };
}

export function defaultCustomScenarioDraft(
  layoutSummary: KitchenFloorLayoutSummary,
  layout: FloorLayoutDocument,
  timeZone: string,
  localDate: string,
): CustomScenarioFormDraft {
  const roles = pickEquipmentRoles(layout);
  return {
    title: "Morning bakery shift",
    note: "Customer-authored shift scenario from the Simulator.",
    floorLayoutId: layoutSummary.layoutId,
    shiftStartMinute: 360,
    shiftHorizonSeconds: 21_600,
    walkSpeedPreset: "standard",
    staff: [
      {
        key: "staff-1",
        label: "Head baker",
        initialStationId: roles.prepId,
        shiftStartMinute: 360,
        shiftEndMinute: 720,
        hourlyRateMinor: 1600,
      },
      {
        key: "staff-2",
        label: "Oven operator",
        initialStationId: roles.bakeId,
        shiftStartMinute: 360,
        shiftEndMinute: 720,
        hourlyRateMinor: 1450,
      },
    ],
    workflows: [
      {
        key: "wf-1",
        productName: "Morning financier",
        commerceInventoryItemId: null,
        batchYieldPieces: 24,
        outputDestinationRole: "serving",
        prepMinutes: 12,
        bakeMinutes: 18,
        packMinutes: 6,
        prepEquipmentId: roles.prepId,
        bakeEquipmentId: roles.bakeId,
        packEquipmentId: roles.packId,
      },
      {
        key: "wf-2",
        productName: "Savoury pie",
        commerceInventoryItemId: null,
        batchYieldPieces: 12,
        outputDestinationRole: "serving",
        prepMinutes: 18,
        bakeMinutes: 35,
        packMinutes: 8,
        prepEquipmentId: roles.prepId,
        bakeEquipmentId: roles.bakeId,
        packEquipmentId: roles.packId,
      },
    ],
    demandKind: "weekday_curve",
    timeZone,
    localDate,
    targetWeekday: 6,
    lookbackDays: 28,
    demandScalePct: 100,
    includeUncensoredDemand: false,
    arrivals: [
      { key: "arr-1", workflowKey: "wf-1", offsetMinutes: 0, batches: 2 },
      { key: "arr-2", workflowKey: "wf-2", offsetMinutes: 20, batches: 2 },
    ],
    rejectRatePct: 1.5,
    shelfWastePct: 2.0,
    orderSlaMinutes: 15,
    electricityRateMinorPerKwh: 34,
    seed: 42,
  };
}

export function isCustomMultiStepWorkflow(wf: DraftWorkflowRow): boolean {
  if (wf.stepsEdited === true || wf.preservedSteps === undefined) return false;
  const keys = wf.preservedSteps.map((s) => s.stepKey);
  return !(
    keys.length === 3 &&
    keys[0] === "prep" &&
    keys[1] === "bake" &&
    keys[2] === "pack"
  );
}

export function draftFromCustomerScenario(
  document: CustomerScenarioDocument,
  layout: FloorLayoutDocument,
  fallbackTimeZone: string,
  fallbackLocalDate: string,
): CustomScenarioFormDraft {
  const roles = pickEquipmentRoles(layout);
  const staff: DraftStaffRow[] = document.staff.map((person, index) => ({
    key: `staff-${index + 1}`,
    existingWorkerId: person.workerId,
    label: person.label,
    initialStationId: person.initialStationId,
    shiftStartMinute: person.shiftStartMinute,
    shiftEndMinute: person.shiftEndMinute,
    hourlyRateMinor: person.hourlyRateMinor,
  }));

  const workflowKeyById = new Map<string, string>();
  const workflows: DraftWorkflowRow[] = document.workflows.map((wf, index) => {
    const key = `wf-${index + 1}`;
    workflowKeyById.set(wf.workflowId, key);
    const prepStep =
      wf.steps.find((s) => s.stepKey === "prep" || s.semanticRole === "prep") ??
      wf.steps[0];
    const bakeStep =
      wf.steps.find(
        (s) =>
          s.stepKey === "bake" ||
          s.semanticRole === "bake" ||
          s.semanticRole === "cool",
      ) ??
      wf.steps[Math.min(1, wf.steps.length - 1)] ??
      prepStep;
    const packStep =
      wf.steps.find(
        (s) =>
          s.stepKey === "pack" ||
          s.semanticRole === "pack" ||
          s.semanticRole === "serve",
      ) ??
      wf.steps[wf.steps.length - 1] ??
      prepStep;

    const toMinutes = (
      seconds: number | undefined,
      fallback: number,
    ): number =>
      seconds !== undefined && Number.isFinite(seconds) && seconds > 0
        ? Math.max(1, Math.round(seconds / 60))
        : fallback;

    return {
      key,
      existingWorkflowId: wf.workflowId,
      existingProductId: wf.productId,
      preservedSteps: wf.steps,
      stepsEdited: false,
      productName: wf.productName,
      commerceInventoryItemId: wf.commerceInventoryItemId,
      batchYieldPieces: wf.batchYieldPieces,
      outputDestinationRole:
        wf.outputDestinationRole === "packed" ? "packed" : "serving",
      prepMinutes: toMinutes(prepStep?.durationSeconds, 12),
      bakeMinutes: toMinutes(bakeStep?.durationSeconds, 20),
      packMinutes: toMinutes(packStep?.durationSeconds, 6),
      prepEquipmentId:
        prepStep?.equipmentIds[0] ?? prepStep?.stationId ?? roles.prepId,
      bakeEquipmentId:
        bakeStep?.equipmentIds[0] ?? bakeStep?.stationId ?? roles.bakeId,
      packEquipmentId:
        packStep?.equipmentIds[0] ?? packStep?.stationId ?? roles.packId,
    };
  });

  const fallbackWfKey = workflows[0]?.key ?? "wf-1";
  const arrivals: DraftArrivalRow[] = document.demand.arrivals.map(
    (entry, index) => ({
      key: `arr-${index + 1}`,
      workflowKey: workflowKeyById.get(entry.workflowId) ?? fallbackWfKey,
      offsetMinutes: Math.max(0, Math.round(entry.offsetSeconds / 60)),
      batches: entry.batches,
    }),
  );

  const analyticsDemand =
    document.demand.kind === "manual" ? null : document.demand;
  const draft: CustomScenarioFormDraft = {
    title: document.title,
    note: document.note,
    floorLayoutId: layout.layoutId,
    shiftStartMinute: document.shiftStartMinute,
    shiftHorizonSeconds: document.shiftHorizonSeconds,
    walkSpeedPreset: document.walkSpeedPreset,
    staff,
    workflows,
    demandKind: document.demand.kind,
    timeZone: analyticsDemand?.timeZone ?? fallbackTimeZone,
    localDate: analyticsDemand?.localDate ?? fallbackLocalDate,
    targetWeekday: analyticsDemand?.targetWeekday ?? 6,
    lookbackDays: analyticsDemand?.lookbackDays ?? 28,
    demandScalePct: analyticsDemand?.demandScalePct ?? 100,
    includeUncensoredDemand: analyticsDemand?.includeUncensoredDemand ?? false,
    arrivals,
    rejectRatePct: document.calibration.rejectRatePct,
    shelfWastePct: document.calibration.shelfWastePct,
    orderSlaMinutes: Math.max(
      1,
      Math.round(document.calibration.orderSlaSeconds / 60),
    ),
    electricityRateMinorPerKwh: document.calibration.electricityRateMinorPerKwh,
    seed: document.calibration.seed,
  };

  return reconcileDraftWithLayout(draft, layout);
}

export function reconcileDraftWithLayout(
  draft: CustomScenarioFormDraft,
  layout: FloorLayoutDocument,
): CustomScenarioFormDraft {
  const validIds = new Set(layout.equipment.map((eq) => eq.instanceId));
  const roles = pickEquipmentRoles(layout);
  const keepOr = (id: string, fallback: string): string =>
    validIds.has(id) ? id : fallback;

  return {
    ...draft,
    floorLayoutId: layout.layoutId,
    staff: draft.staff.map((person) => ({
      ...person,
      initialStationId: keepOr(person.initialStationId, roles.prepId),
    })),
    workflows: draft.workflows.map((wf) => ({
      ...wf,
      prepEquipmentId: keepOr(wf.prepEquipmentId, roles.prepId),
      bakeEquipmentId: keepOr(wf.bakeEquipmentId, roles.bakeId),
      packEquipmentId: keepOr(wf.packEquipmentId, roles.packId),
      preservedSteps: wf.preservedSteps?.map((step) => ({
        ...step,
        stationId: keepOr(step.stationId, roles.prepId),
        equipmentIds: step.equipmentIds.map((eqId) =>
          keepOr(eqId, roles.prepId),
        ),
      })),
    })),
  };
}

export function buildCustomerScenarioDocument(
  draft: CustomScenarioFormDraft,
  layoutSummary: KitchenFloorLayoutSummary,
  layout: FloorLayoutDocument,
  scenarioIdOverride?: string,
): Readonly<
  | { ok: true; document: CustomerScenarioDocument }
  | { ok: false; message: string }
> {
  if (layout.equipment.length === 0) {
    return {
      ok: false,
      message: "Selected floor layout has no equipment stations.",
    };
  }
  if (draft.staff.length === 0) {
    return { ok: false, message: "Add at least one staff member." };
  }
  if (draft.workflows.length === 0) {
    return { ok: false, message: "Add at least one product workflow." };
  }

  const normalized = reconcileDraftWithLayout(draft, layout);
  const scenarioId =
    scenarioIdOverride !== undefined && scenarioIdOverride.length > 0
      ? slugifyScenarioId(scenarioIdOverride, "custom-scenario")
      : slugifyScenarioId(normalized.title, "custom-scenario");

  const usedWorkers = new Set<string>();
  const staff = normalized.staff.map((person, index) => {
    const label = person.label.trim() || `Baker ${index + 1}`;
    const start = Math.max(
      0,
      Math.min(1438, Math.round(person.shiftStartMinute)),
    );
    const end = Math.max(
      start + 15,
      Math.min(1440, Math.round(person.shiftEndMinute)),
    );
    return {
      workerId: uniqueSlug(
        person.existingWorkerId ?? label,
        usedWorkers,
        `baker-${index + 1}`,
      ),
      label: label.slice(0, 120),
      initialStationId: person.initialStationId,
      shiftStartMinute: start,
      shiftEndMinute: end,
      hourlyRateMinor:
        person.hourlyRateMinor === null
          ? null
          : Math.max(0, Math.round(person.hourlyRateMinor)),
    };
  });
  const activeWorkerIds = new Set(staff.map((s) => s.workerId));

  const usedWorkflows = new Set<string>();
  const workflowIdByKey = new Map<string, string>();
  const workflows = normalized.workflows.map((wf, index) => {
    const name = wf.productName.trim() || `Product ${index + 1}`;
    const workflowId = uniqueSlug(
      wf.existingWorkflowId ?? name,
      usedWorkflows,
      `product-${index + 1}`,
    );
    workflowIdByKey.set(wf.key, workflowId);
    const prepSec = Math.max(60, Math.round(wf.prepMinutes * 60));
    const bakeSec = Math.max(60, Math.round(wf.bakeMinutes * 60));
    const packSec = Math.max(60, Math.round(wf.packMinutes * 60));
    const steps =
      wf.stepsEdited !== true &&
      wf.preservedSteps !== undefined &&
      wf.preservedSteps.length > 0
        ? wf.preservedSteps.map((step) => ({
            ...step,
            workerIds: step.workerIds.filter((id) => activeWorkerIds.has(id)),
          }))
        : [
            {
              stepKey: "prep",
              label: `Prep ${name}`.slice(0, 120),
              kind: "work" as const,
              semanticRole: "prep" as const,
              durationSeconds: prepSec,
              equipmentIds: [wf.prepEquipmentId],
              stationId: wf.prepEquipmentId,
              workerIds: [],
              prerequisites: [],
            },
            {
              stepKey: "bake",
              label: `Bake ${name}`.slice(0, 120),
              kind: "wait" as const,
              semanticRole: "bake" as const,
              durationSeconds: bakeSec,
              equipmentIds: [wf.bakeEquipmentId],
              stationId: wf.bakeEquipmentId,
              workerIds: [],
              prerequisites: ["prep"],
            },
            {
              stepKey: "pack",
              label: `Finish & pack ${name}`.slice(0, 120),
              kind: "work" as const,
              semanticRole: "pack" as const,
              durationSeconds: packSec,
              equipmentIds: [wf.packEquipmentId],
              stationId: wf.packEquipmentId,
              workerIds: [],
              prerequisites: ["bake"],
            },
          ];

    return {
      workflowId,
      productId: wf.existingProductId ?? workflowId,
      productName: name.slice(0, 120),
      commerceInventoryItemId: wf.commerceInventoryItemId,
      batchYieldPieces: Math.max(1, Math.round(wf.batchYieldPieces)),
      outputDestinationId: slugifyScenarioId(
        `${workflowId}-${wf.outputDestinationRole}`,
        `dest-${index + 1}`,
      ),
      outputDestinationRole: wf.outputDestinationRole,
      steps,
    };
  });

  const fallbackWorkflowId = workflows[0]!.workflowId;
  const maxOffset = Math.max(
    0,
    Math.min(86_399, normalized.shiftHorizonSeconds - 60),
  );
  const arrivals = normalized.arrivals
    .map((entry) => ({
      workflowId: workflowIdByKey.get(entry.workflowKey) ?? fallbackWorkflowId,
      offsetSeconds: Math.max(
        0,
        Math.min(maxOffset, Math.round(entry.offsetMinutes * 60)),
      ),
      batches: Math.max(1, Math.round(entry.batches)),
    }))
    .slice(0, 500);

  if (arrivals.length === 0) {
    return { ok: false, message: "Add at least one demand arrival." };
  }

  const demand =
    normalized.demandKind === "manual"
      ? { kind: "manual" as const, arrivals }
      : {
          kind: normalized.demandKind,
          timeZone: normalized.timeZone.trim() || "Asia/Tokyo",
          localDate:
            normalized.demandKind === "historical_day"
              ? normalized.localDate
              : null,
          targetWeekday:
            normalized.demandKind === "weekday_curve"
              ? Math.max(0, Math.min(6, Math.round(normalized.targetWeekday)))
              : null,
          lookbackDays:
            normalized.demandKind === "weekday_curve"
              ? Math.max(7, Math.min(56, Math.round(normalized.lookbackDays)))
              : null,
          demandScalePct: Math.max(
            10,
            Math.min(500, Math.round(normalized.demandScalePct)),
          ),
          includeUncensoredDemand: Boolean(normalized.includeUncensoredDemand),
          arrivals,
        };

  const candidate: CustomerScenarioDocument = {
    schema: "customer_scenario.v1",
    scenarioId,
    locationId: layoutSummary.locationId,
    title: (normalized.title.trim() || "Custom scenario").slice(0, 120),
    note: normalized.note.trim().slice(0, 2000),
    floorLayoutId: layoutSummary.layoutId,
    floorLayoutDigest: layoutSummary.currentDigest,
    walkSpeedPreset: normalized.walkSpeedPreset,
    shiftStartMinute: Math.max(
      0,
      Math.min(1439, Math.round(normalized.shiftStartMinute)),
    ),
    shiftHorizonSeconds: Math.max(
      600,
      Math.min(86_400, Math.round(normalized.shiftHorizonSeconds)),
    ),
    staff,
    workflows,
    demand,
    calibration: {
      rejectRatePct: Math.max(0, Math.min(100, normalized.rejectRatePct)),
      shelfWastePct: Math.max(0, Math.min(100, normalized.shelfWastePct)),
      orderSlaSeconds: Math.max(
        60,
        Math.min(14_400, Math.round(normalized.orderSlaMinutes * 60)),
      ),
      electricityRateMinorPerKwh:
        normalized.electricityRateMinorPerKwh === null
          ? null
          : Math.max(0, Math.round(normalized.electricityRateMinorPerKwh)),
      seed: Math.max(0, Math.min(2_147_483_647, Math.round(normalized.seed))),
    },
  };

  const parsed = parseCustomerScenarioDocument(candidate);
  return parsed.ok
    ? { ok: true, document: parsed.value }
    : { ok: false, message: parsed.message };
}
