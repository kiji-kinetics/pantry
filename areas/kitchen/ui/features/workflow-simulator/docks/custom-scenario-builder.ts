import {
  parseCustomerScenarioDocument,
  type CustomerScenarioDocument,
} from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import type { FloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import type { BakeryWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import type { KitchenFloorLayoutSummary } from "@kiji-kinetics/kitchen-control-api";

export type CustomScenarioDemandKind =
  "manual" | "weekday_curve" | "historical_day" | "production_plan";

export type WalkSpeedPreset = "standard" | "brisk" | "congested-aisle";

type StepKind = "work" | "wait" | "inspect";

type StepSemanticRole =
  "prep" | "bake" | "cool" | "pack" | "serve" | "clean" | "inspect";

/** Plain-language 3-choice step type shown in Layer 3 ("More options"). */
export type StepTypePreset = "hands_on" | "timer" | "check";

export type DraftStaffRow = Readonly<{
  key: string;
  existingWorkerId?: string;
  label: string;
  initialStationId: string;
  shiftStartMinute: number;
  shiftEndMinute: number;
  hourlyRateMinor: number | null;
}>;

export type DraftStepRow = Readonly<{
  stepKey: string;
  label: string;
  kind: StepKind;
  semanticRole: StepSemanticRole;
  minutes: number;
  stationId: string;
  /** Empty means any available worker on shift. Ignored for `wait` / `inspect`. */
  workerIds: readonly string[];
  /** Prerequisite `stepKey`s within the same workflow. */
  prerequisites: readonly string[];
}>;

export type DraftWorkflowRow = Readonly<{
  key: string;
  existingWorkflowId?: string;
  existingProductId?: string;
  productName: string;
  commerceInventoryItemId: string | null;
  batchYieldPieces: number;
  outputDestinationRole: "serving" | "packed";
  steps: readonly DraftStepRow[];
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

type WorkflowDagMetrics = Readonly<{
  depthByKey: ReadonlyMap<string, number>;
  finishMinutesByKey: ReadonlyMap<string, number>;
  criticalPathMinutes: number;
  handsOnMinutes: number;
  timerMinutes: number;
  checkMinutes: number;
  hasCycle: boolean;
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

export function stepTypeFromStep(
  step: Pick<DraftStepRow, "kind">,
): StepTypePreset {
  if (step.kind === "wait") return "timer";
  if (step.kind === "inspect") return "check";
  return "hands_on";
}

export function applyStepType(
  step: DraftStepRow,
  preset: StepTypePreset,
): DraftStepRow {
  if (preset === "timer") {
    return {
      ...step,
      kind: "wait",
      semanticRole: step.semanticRole === "cool" ? "cool" : "bake",
      workerIds: [],
    };
  }
  if (preset === "check") {
    return {
      ...step,
      kind: "inspect",
      semanticRole: "inspect",
      workerIds: [],
    };
  }
  return {
    ...step,
    kind: "work",
    semanticRole:
      step.semanticRole === "bake" ||
      step.semanticRole === "cool" ||
      step.semanticRole === "inspect"
        ? "prep"
        : step.semanticRole,
  };
}

export function defaultStandardSteps(
  layout: FloorLayoutDocument,
  productName: string,
  durations?: Readonly<{ prep?: number; bake?: number; pack?: number }>,
): readonly DraftStepRow[] {
  const roles = pickEquipmentRoles(layout);
  const name = productName.trim();
  const suffix = name.length > 0 ? ` ${name}` : "";
  return [
    {
      stepKey: "prep",
      label: `Prep${suffix}`.slice(0, 120),
      kind: "work",
      semanticRole: "prep",
      minutes: durations?.prep ?? 12,
      stationId: roles.prepId,
      workerIds: [],
      prerequisites: [],
    },
    {
      stepKey: "bake",
      label: `Bake${suffix}`.slice(0, 120),
      kind: "wait",
      semanticRole: "bake",
      minutes: durations?.bake ?? 18,
      stationId: roles.bakeId,
      workerIds: [],
      prerequisites: ["prep"],
    },
    {
      stepKey: "pack",
      label: `Finish & pack${suffix}`.slice(0, 120),
      kind: "work",
      semanticRole: "pack",
      minutes: durations?.pack ?? 6,
      stationId: roles.packId,
      workerIds: [],
      prerequisites: ["bake"],
    },
  ];
}

export function makeNextStepKey(
  existing: readonly DraftStepRow[],
  preferredLabel: string,
): string {
  const used = new Set(existing.map((s) => s.stepKey));
  return uniqueSlug(preferredLabel, used, `step-${existing.length + 1}`);
}

function inferSemanticRoleFromCanvasNode(
  kind: StepKind,
  nodeId: string,
  label: string,
): StepSemanticRole {
  if (kind === "inspect") return "inspect";
  const text = `${nodeId} ${label}`;
  if (/bake|oven|roast|proof|brew|steam|espresso/iu.test(text)) return "bake";
  if (/cool|chill|rest|rack/iu.test(text)) return "cool";
  if (/pack|box|wrap|bag/iu.test(text)) return "pack";
  if (/serve|pass|hand|cup|pour/iu.test(text)) return "serve";
  if (/clean|wash|sanit/iu.test(text)) return "clean";
  return kind === "wait" ? "bake" : "prep";
}

function resolveCanvasNodeStationId(
  layout: FloorLayoutDocument,
  roles: LayoutEquipmentRoles,
  role: StepSemanticRole,
  candidateIds: readonly string[],
): string {
  const validIds = new Set(layout.equipment.map((eq) => eq.instanceId));
  for (const candidate of candidateIds) {
    if (validIds.has(candidate)) return candidate;
  }
  const combined = candidateIds.join(" ");
  if (/oven|bake|mbco|deck|brew|espresso|steam|hob/iu.test(combined)) {
    return roles.bakeId;
  }
  if (/pack|cool|rack|counter|serve|pass/iu.test(combined)) {
    return roles.packId;
  }
  if (role === "bake") return roles.bakeId;
  if (role === "cool" || role === "pack" || role === "serve") {
    return roles.packId;
  }
  return roles.prepId;
}

/**
 * Converts an applied Plan 84 Workflow Canvas document (`BakeryWorkflowDocument`)
 * into cycle-free `DraftStepRow[]` mapped onto the scenario's active floor layout.
 * Skips reject-rework branches so the imported DAG models the primary production path.
 */
export function stepsFromBakeryWorkflowDocument(
  document: BakeryWorkflowDocument,
  layout: FloorLayoutDocument,
): readonly DraftStepRow[] {
  const graph = document.workflows[0];
  if (graph === undefined || graph.nodes.length === 0) {
    return defaultStandardSteps(layout, document.title);
  }

  const isRejectNode = (
    node: BakeryWorkflowDocument["workflows"][number]["nodes"][number],
  ): boolean => {
    const exec = node.body.executor;
    if (exec.kind === "after-inspection" && exec.outcome === "reject") {
      return true;
    }
    if (exec.kind === "inspection" && exec.when?.outcome === "reject") {
      return true;
    }
    return false;
  };

  const primaryNodes = graph.nodes.filter((n) => !isRejectNode(n));
  const selectedNodes = (
    primaryNodes.length > 0 ? primaryNodes : graph.nodes
  ).slice(0, 48);

  const batchProgramDurationUs = new Map<string, number>();
  for (const resource of document.world.resources) {
    if (resource.kind !== "batch") continue;
    for (const program of resource.programs) {
      batchProgramDurationUs.set(
        `${String(resource.id)}/${String(program.id)}`,
        Number(program.duration),
      );
    }
  }

  const roles = pickEquipmentRoles(layout);
  const usedKeys = new Set<string>();
  const keyByNodeId = new Map<string, string>();
  const steps: DraftStepRow[] = selectedNodes.map((node, index) => {
    const rawId = String(node.id);
    const stepKey = uniqueSlug(rawId, usedKeys, `step-${index + 1}`);
    keyByNodeId.set(rawId, stepKey);

    const exec =
      node.body.executor.kind === "after-inspection"
        ? node.body.executor.work
        : node.body.executor;

    let kind: StepKind;
    let minutes: number;
    const candidateStations = node.body.claims.map((c) => String(c.resource));

    if (exec.kind === "inspection") {
      kind = "inspect";
      minutes = 2;
    } else if (exec.kind === "attended") {
      kind = "work";
      minutes = Math.max(
        1,
        Math.min(1440, Math.round(Number(exec.duration) / 60_000_000)),
      );
      candidateStations.push(String(exec.start));
    } else if (exec.kind === "declared") {
      kind = "wait";
      minutes = Math.max(
        1,
        Math.min(1440, Math.round(Number(exec.duration) / 60_000_000)),
      );
    } else if (exec.kind === "batch") {
      kind = "wait";
      const durUs = batchProgramDurationUs.get(
        `${String(exec.resource)}/${String(exec.program)}`,
      );
      minutes =
        durUs !== undefined && Number.isFinite(durUs) && durUs > 0
          ? Math.max(1, Math.min(1440, Math.round(durUs / 60_000_000)))
          : 15;
      candidateStations.push(String(exec.resource));
    } else {
      kind = "wait";
      minutes = 2;
    }

    const label = (node.label.trim() || `Step ${index + 1}`).slice(0, 120);
    const semanticRole = inferSemanticRoleFromCanvasNode(kind, rawId, label);
    const stationId = resolveCanvasNodeStationId(
      layout,
      roles,
      semanticRole,
      candidateStations,
    );

    return {
      stepKey,
      label,
      kind,
      semanticRole,
      minutes,
      stationId,
      workerIds: [],
      prerequisites: [],
    };
  });

  // Wire directed DAG edges while guarding against self-loops or cycles.
  for (const edge of graph.edges) {
    if (edge.branch === "reject") continue;
    const fromKey = keyByNodeId.get(String(edge.from));
    const toKey = keyByNodeId.get(String(edge.to));
    if (fromKey === undefined || toKey === undefined || fromKey === toKey) {
      continue;
    }
    const targetIdx = steps.findIndex((s) => s.stepKey === toKey);
    if (targetIdx < 0) continue;
    const target = steps[targetIdx]!;
    if (
      target.prerequisites.includes(fromKey) ||
      target.prerequisites.length >= 16
    ) {
      continue;
    }
    if (wouldStepPrerequisiteCycle(steps, toKey, fromKey)) continue;
    steps[targetIdx] = {
      ...target,
      prerequisites: [...target.prerequisites, fromKey],
    };
  }

  return steps;
}

export function computeWorkflowDagMetrics(
  steps: readonly DraftStepRow[],
): WorkflowDagMetrics {
  const byKey = new Map(steps.map((s) => [s.stepKey, s]));
  const depthByKey = new Map<string, number>();
  const finishMinutesByKey = new Map<string, number>();
  let hasCycle = false;

  const walk = (
    key: string,
    visiting: Set<string>,
  ): Readonly<{ depth: number; finish: number }> => {
    const cachedDepth = depthByKey.get(key);
    const cachedFinish = finishMinutesByKey.get(key);
    if (cachedDepth !== undefined && cachedFinish !== undefined) {
      return { depth: cachedDepth, finish: cachedFinish };
    }
    if (visiting.has(key)) {
      hasCycle = true;
      return { depth: 0, finish: 0 };
    }
    const step = byKey.get(key);
    if (step === undefined) return { depth: 0, finish: 0 };
    visiting.add(key);
    let maxDepth = -1;
    let maxFinish = 0;
    for (const prereq of step.prerequisites) {
      if (!byKey.has(prereq)) continue;
      if (prereq === key) {
        hasCycle = true;
        continue;
      }
      const parent = walk(prereq, visiting);
      maxDepth = Math.max(maxDepth, parent.depth);
      maxFinish = Math.max(maxFinish, parent.finish);
    }
    visiting.delete(key);
    const depth = maxDepth + 1;
    const finish = maxFinish + Math.max(1, Math.round(step.minutes));
    depthByKey.set(key, depth);
    finishMinutesByKey.set(key, finish);
    return { depth, finish };
  };

  let criticalPathMinutes = 0;
  let handsOnMinutes = 0;
  let timerMinutes = 0;
  let checkMinutes = 0;

  for (const step of steps) {
    const { finish } = walk(step.stepKey, new Set());
    criticalPathMinutes = Math.max(criticalPathMinutes, finish);
    const mins = Math.max(1, Math.round(step.minutes));
    if (step.kind === "wait") {
      timerMinutes += mins;
    } else if (step.kind === "inspect") {
      checkMinutes += mins;
    } else {
      handsOnMinutes += mins;
    }
  }

  return {
    depthByKey,
    finishMinutesByKey,
    criticalPathMinutes,
    handsOnMinutes,
    timerMinutes,
    checkMinutes,
    hasCycle,
  };
}

/**
 * Returns true if adding `candidateParentKey` as a prerequisite of `stepKey`
 * would introduce a cycle (including self-dependency).
 */
export function wouldStepPrerequisiteCycle(
  steps: readonly DraftStepRow[],
  stepKey: string,
  candidateParentKey: string,
): boolean {
  if (stepKey === candidateParentKey) return true;
  const byKey = new Map(steps.map((s) => [s.stepKey, s]));
  const visited = new Set<string>();
  const stack: string[] = [candidateParentKey];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === stepKey) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = byKey.get(current);
    if (node !== undefined) {
      for (const parent of node.prerequisites) {
        stack.push(parent);
      }
    }
  }
  return false;
}

/**
 * Resolves each draft staff row's stable `workerId` deterministically so the
 * UI (`Assigned to`) and document builder agree before and after save.
 */
export function resolveDraftStaffWorkerIds(
  staff: readonly DraftStaffRow[],
): ReadonlyMap<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  staff.forEach((person, index) => {
    const label = person.label.trim() || `Baker ${index + 1}`;
    const workerId = uniqueSlug(
      person.existingWorkerId ?? label,
      used,
      `baker-${index + 1}`,
    );
    map.set(person.key, workerId);
  });
  return map;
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
        steps: defaultStandardSteps(layout, "Morning financier", {
          prep: 12,
          bake: 18,
          pack: 6,
        }),
      },
      {
        key: "wf-2",
        productName: "Savoury pie",
        commerceInventoryItemId: null,
        batchYieldPieces: 12,
        outputDestinationRole: "serving",
        steps: defaultStandardSteps(layout, "Savoury pie", {
          prep: 18,
          bake: 35,
          pack: 8,
        }),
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

export function draftFromCustomerScenario(
  document: CustomerScenarioDocument,
  layout: FloorLayoutDocument,
  fallbackTimeZone: string,
  fallbackLocalDate: string,
): CustomScenarioFormDraft {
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
    const steps: DraftStepRow[] = wf.steps.map((step) => ({
      stepKey: step.stepKey,
      label: step.label,
      kind: step.kind,
      semanticRole: step.semanticRole,
      minutes: Math.max(1, Math.round(step.durationSeconds / 60)),
      stationId: step.equipmentIds[0] ?? step.stationId,
      workerIds: step.kind === "work" ? [...step.workerIds] : [],
      prerequisites: [...step.prerequisites],
    }));

    return {
      key,
      existingWorkflowId: wf.workflowId,
      existingProductId: wf.productId,
      productName: wf.productName,
      commerceInventoryItemId: wf.commerceInventoryItemId,
      batchYieldPieces: wf.batchYieldPieces,
      outputDestinationRole:
        wf.outputDestinationRole === "packed" ? "packed" : "serving",
      steps:
        steps.length > 0 ? steps : defaultStandardSteps(layout, wf.productName),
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
  const fallbackForRole = (role: StepSemanticRole): string => {
    if (role === "bake") return roles.bakeId;
    if (role === "pack" || role === "cool" || role === "serve") {
      return roles.packId;
    }
    return roles.prepId;
  };

  return {
    ...draft,
    floorLayoutId: layout.layoutId,
    staff: draft.staff.map((person) => ({
      ...person,
      initialStationId: keepOr(person.initialStationId, roles.prepId),
    })),
    workflows: draft.workflows.map((wf) => ({
      ...wf,
      steps: wf.steps.map((step) => ({
        ...step,
        stationId: keepOr(step.stationId, fallbackForRole(step.semanticRole)),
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

  const workerIdByStaffKey = resolveDraftStaffWorkerIds(normalized.staff);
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
      workerId: workerIdByStaffKey.get(person.key) ?? `baker-${index + 1}`,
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
  const workflows: CustomerScenarioDocument["workflows"] = [];

  for (let index = 0; index < normalized.workflows.length; index += 1) {
    const wf = normalized.workflows[index]!;
    const name = wf.productName.trim() || `Product ${index + 1}`;
    if (wf.steps.length === 0) {
      return {
        ok: false,
        message: `Workflow "${name}" needs at least one step.`,
      };
    }
    if (wf.steps.length > 48) {
      return {
        ok: false,
        message: `Workflow "${name}" can have at most 48 steps.`,
      };
    }
    const metrics = computeWorkflowDagMetrics(wf.steps);
    if (metrics.hasCycle) {
      return {
        ok: false,
        message: `Workflow "${name}" has circular step dependencies.`,
      };
    }

    const workflowId = uniqueSlug(
      wf.existingWorkflowId ?? name,
      usedWorkflows,
      `product-${index + 1}`,
    );
    workflowIdByKey.set(wf.key, workflowId);

    const usedStepKeys = new Set<string>();
    const remappedStepKey = new Map<string, string>();
    const normalizedStepKeys = wf.steps.map((step, sIdx) => {
      const nextKey = uniqueSlug(
        step.stepKey,
        usedStepKeys,
        `step-${sIdx + 1}`,
      );
      remappedStepKey.set(step.stepKey, nextKey);
      return nextKey;
    });

    const steps = wf.steps.map((step, sIdx) => {
      const stepKey = normalizedStepKeys[sIdx]!;
      const label = (step.label.trim() || `Step ${sIdx + 1}`).slice(0, 120);
      const durationSeconds = Math.max(
        60,
        Math.min(86_400, Math.round(step.minutes * 60)),
      );
      // Compiler invariants:
      // - `inspect` holds zero equipment claims and no worker assignments.
      // - `wait` claims its station equipment with zero worker assignments.
      // - `work` claims its station equipment and optional pinned workers.
      const equipmentIds = step.kind === "inspect" ? [] : [step.stationId];
      const workerIds =
        step.kind === "work"
          ? [...new Set(step.workerIds.filter((id) => activeWorkerIds.has(id)))]
          : [];
      const prerequisites = [
        ...new Set(
          step.prerequisites
            .map((p) => remappedStepKey.get(p))
            .filter((p): p is string => p !== undefined && p !== stepKey),
        ),
      ].slice(0, 16);

      return {
        stepKey,
        label,
        kind: step.kind,
        semanticRole: step.semanticRole,
        durationSeconds,
        equipmentIds,
        stationId: step.stationId,
        workerIds,
        prerequisites,
      };
    });

    workflows.push({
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
    });
  }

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
