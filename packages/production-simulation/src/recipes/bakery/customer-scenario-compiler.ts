import type {
  CustomerScenarioDocument,
  CustomerScenarioSweepVariant,
} from "@kiji-kinetics/bakery-model/bakery-customer-scenario";
import type { FloorLayoutDocument } from "@kiji-kinetics/bakery-model/bakery-floor-layout";
import { canonicalJson, sha256Hex } from "@kiji-kinetics/std";
import { admitScenario } from "../../admission.ts";
import { solveFloorWalkGraph } from "../../floor/walk-graph.ts";
import { authoredId, parseSha256Hex, type ResourceId } from "../../identity.ts";
import {
  claim,
  count,
  exitOutput,
  seconds,
  taskKey,
} from "./scenario-builder.ts";
import {
  DISPATCH_POLICY,
  MAX_EVENT_CAP,
  SCENARIO_SCHEMA_VERSION,
  type ArrivalSource,
  type AvailabilityInterval,
  type CompiledScenario,
  type ProductDefinition,
  type ReportingDestination,
  type ResourceDefinition,
  type TaskDefinition,
  type WorkflowDefinition,
} from "../../scenario.ts";
import {
  MAX_LOGICAL_MICROSECONDS,
  TICK_MICROSECONDS,
  ZERO_TIME,
  interval,
  logicalTime,
  timeFromSeconds,
  type LogicalTime,
} from "../../time.ts";

/**
 * Plan 107 (Phase 2): Generic customer scenario compiler built directly on
 * Refactor 18 Step 17's `scenario-builder.ts` and `floor/walk-graph.ts`.
 *
 * Compiles any tenant `CustomerScenarioDocument` + `FloorLayoutDocument`
 * (arbitrary room dimensions, arbitrary equipment lineup, arbitrary staff
 * roster and shift hours, and custom product workflows) into a valid
 * `CompiledScenario` ready for `admitScenario` and `runRecordedSchedule`.
 *
 * Zero hardcoded recipe names, zero magic resource rewrites, zero PII.
 */

export type CompiledCustomerScenarioMeta = Readonly<{
  semanticDestinations: Readonly<
    Record<string, "serving" | "packed" | "waste" | "intermediate">
  >;
  semanticTasks: Readonly<Record<string, string>>;
  equipmentRatedKw: Readonly<Record<string, number>>;
  staffHourlyRateMinor: Readonly<Record<string, number | null>>;
  workflowProducts: Readonly<
    Record<
      string,
      Readonly<{
        productId: string;
        productName: string;
        commerceInventoryItemId: string | null;
        batchYieldPieces: number;
        outputDestinationId: string;
      }>
    >
  >;
  walkDistancesMeters: Readonly<Record<string, number>>;
}>;

type CompileCustomerScenarioResult =
  | Readonly<{
      ok: true;
      scenario: CompiledScenario;
      scenarioDigest: string;
      meta: CompiledCustomerScenarioMeta;
    }>
  | Readonly<{ ok: false; message: string }>;

function snapLogicalTime(
  offsetSeconds: number,
  horizonSeconds: number,
): LogicalTime {
  const clamped = Math.max(
    0,
    Math.min(horizonSeconds - 1, Math.round(offsetSeconds)),
  );
  const us = Math.min(
    MAX_LOGICAL_MICROSECONDS,
    Math.floor((clamped * 1_000_000) / TICK_MICROSECONDS) * TICK_MICROSECONDS,
  );
  const parsed = logicalTime(us);
  if (!parsed.ok) {
    throw new Error(`Invalid logical time offset: ${offsetSeconds}`);
  }
  return parsed.value;
}

/**
 * Applies a bounded sweep variant (staff count, equipment capacity overrides,
 * demand scale %, walk-speed preset) onto a scenario + floor layout pair
 * without mutating the originals.
 */
export function applySweepVariantToScenario(
  scenario: CustomerScenarioDocument,
  layout: FloorLayoutDocument,
  variant: CustomerScenarioSweepVariant,
): Readonly<{
  scenario: CustomerScenarioDocument;
  layout: FloorLayoutDocument;
}> {
  const nextLayout: FloorLayoutDocument = {
    ...layout,
    equipment: layout.equipment.map((eq) => {
      const override = variant.equipmentCapacityOverrides[eq.instanceId];
      return override === undefined ? eq : { ...eq, capacity: override };
    }),
  };

  let nextStaff = [...scenario.staff];
  if (variant.staffCount !== null) {
    if (variant.staffCount < nextStaff.length) {
      nextStaff = nextStaff.slice(0, variant.staffCount);
    } else if (variant.staffCount > nextStaff.length && nextStaff.length > 0) {
      const template = nextStaff[nextStaff.length - 1]!;
      let suffix = nextStaff.length + 1;
      const taken = new Set(nextStaff.map((s) => s.workerId));
      while (nextStaff.length < variant.staffCount) {
        let candidate = `staff-${suffix}`;
        while (taken.has(candidate)) {
          suffix += 1;
          candidate = `staff-${suffix}`;
        }
        taken.add(candidate);
        nextStaff.push({
          ...template,
          workerId: candidate,
          label: `${template.label} #${suffix}`,
        });
        suffix += 1;
      }
    }
  }
  const activeWorkerIds = new Set(nextStaff.map((s) => s.workerId));
  const allWorkerIds = nextStaff.map((s) => s.workerId);

  const nextWorkflows = scenario.workflows.map((wf) => ({
    ...wf,
    steps: wf.steps.map((step) => {
      if (step.kind !== "work") return step;
      if (step.workerIds.length === 0) return step;
      const kept = step.workerIds.filter((id) => activeWorkerIds.has(id));
      const coveredAllOriginal =
        step.workerIds.length >= scenario.staff.length;
      return {
        ...step,
        workerIds:
          coveredAllOriginal || kept.length === 0 ? allWorkerIds : kept,
      };
    }),
  }));

  const scaleFactor = variant.demandScalePct / 100;
  const scaledArrivals = scenario.demand.arrivals.map((entry) => ({
    ...entry,
    batches: Math.max(1, Math.round(entry.batches * scaleFactor)),
  }));

  const nextScenario: CustomerScenarioDocument = {
    ...scenario,
    walkSpeedPreset: variant.walkSpeedPreset ?? scenario.walkSpeedPreset,
    staff: nextStaff,
    workflows: nextWorkflows,
    demand:
      scenario.demand.kind === "manual"
        ? { kind: "manual", arrivals: scaledArrivals }
        : {
            ...scenario.demand,
            demandScalePct: Math.max(
              10,
              Math.min(
                500,
                Math.round(scenario.demand.demandScalePct * scaleFactor),
              ),
            ),
            arrivals: scaledArrivals,
          },
  };

  return { scenario: nextScenario, layout: nextLayout };
}

/**
 * Compiles a `CustomerScenarioDocument` and its `FloorLayoutDocument` into an
 * engine-admitted `CompiledScenario` plus semantic and electrical metadata.
 */
export async function compileCustomerScenario(
  scenario: CustomerScenarioDocument,
  layout: FloorLayoutDocument,
): Promise<CompileCustomerScenarioResult> {
  const equipmentIds = new Set(layout.equipment.map((eq) => eq.instanceId));
  if (equipmentIds.size === 0) {
    return {
      ok: false,
      message: "Floor layout must contain at least one placed equipment item.",
    };
  }

  for (const person of scenario.staff) {
    if (!equipmentIds.has(person.initialStationId)) {
      return {
        ok: false,
        message: `Staff ${person.workerId} initialStationId ${person.initialStationId} is not in floor layout ${layout.layoutId}.`,
      };
    }
  }
  for (const wf of scenario.workflows) {
    for (const step of wf.steps) {
      if (!equipmentIds.has(step.stationId)) {
        return {
          ok: false,
          message: `Workflow ${wf.workflowId} step ${step.stepKey} references unknown station ${step.stationId}.`,
        };
      }
      for (const eqId of step.equipmentIds) {
        if (!equipmentIds.has(eqId)) {
          return {
            ok: false,
            message: `Workflow ${wf.workflowId} step ${step.stepKey} claims unknown equipment ${eqId}.`,
          };
        }
      }
    }
  }

  const walkGraph = solveFloorWalkGraph(layout, scenario.walkSpeedPreset);

  const equipmentRatedKw: Record<string, number> = {};
  const resources: ResourceDefinition[] = [];
  for (const eq of layout.equipment) {
    equipmentRatedKw[eq.instanceId] = eq.ratedKw;
    resources.push({
      id: authoredId("resource", eq.instanceId),
      kind: "capacity",
      capacity: eq.capacity,
      configuration: null,
    });
  }

  const horizon = timeFromSeconds(scenario.shiftHorizonSeconds);
  if (!horizon.ok) {
    return { ok: false, message: "Shift horizon is out of engine bounds." };
  }

  const staffHourlyRateMinor: Record<string, number | null> = {};
  const availability: AvailabilityInterval[] = [];
  const allWorkerIds = scenario.staff.map((s) => s.workerId);
  for (const person of scenario.staff) {
    staffHourlyRateMinor[person.workerId] = person.hourlyRateMinor;
    const workerResId = authoredId("resource", person.workerId);
    resources.push({
      id: workerResId,
      kind: "worker",
      capacity: 1,
      configuration: null,
      initialLocation: authoredId("location", person.initialStationId),
      travel: walkGraph.routes,
    });

    // Block periods outside the staff member's shift window via AvailabilityInterval.
    const startOffset = Math.max(
      0,
      (person.shiftStartMinute - scenario.shiftStartMinute) * 60,
    );
    const endOffset = Math.min(
      scenario.shiftHorizonSeconds,
      Math.max(
        startOffset + 60,
        (person.shiftEndMinute - scenario.shiftStartMinute) * 60,
      ),
    );
    if (startOffset > 0) {
      const preEnd = timeFromSeconds(startOffset);
      if (preEnd.ok) {
        const preWindow = interval(ZERO_TIME, preEnd.value);
        if (preWindow.ok) {
          availability.push({
            id: authoredId("availability", `pre-shift-${person.workerId}`),
            resource: workerResId,
            interval: preWindow.value,
          });
        }
      }
    }
    if (endOffset < scenario.shiftHorizonSeconds) {
      const postStart = timeFromSeconds(endOffset);
      if (postStart.ok) {
        const postWindow = interval(postStart.value, horizon.value);
        if (postWindow.ok) {
          availability.push({
            id: authoredId("availability", `post-shift-${person.workerId}`),
            resource: workerResId,
            interval: postWindow.value,
          });
        }
      }
    }
  }

  const productsById = new Map<string, ProductDefinition>();
  const destinationsById = new Map<string, ReportingDestination>();
  const semanticDestinations: Record<
    string,
    "serving" | "packed" | "waste" | "intermediate"
  > = {};
  const semanticTasks: Record<string, string> = {};
  const workflowProducts: Record<
    string,
    Readonly<{
      productId: string;
      productName: string;
      commerceInventoryItemId: string | null;
      batchYieldPieces: number;
      outputDestinationId: string;
    }>
  > = {};
  const workflows: WorkflowDefinition[] = [];

  for (const wf of scenario.workflows) {
    if (!productsById.has(wf.productId)) {
      productsById.set(wf.productId, {
        id: authoredId("product", wf.productId),
        unit: "each",
      });
    }
    const reportingRole =
      wf.outputDestinationRole === "waste"
        ? "loss"
        : wf.outputDestinationRole === "intermediate"
          ? "intermediate-stock"
          : "final-output";
    if (!destinationsById.has(wf.outputDestinationId)) {
      destinationsById.set(wf.outputDestinationId, {
        id: authoredId("destination", wf.outputDestinationId),
        role: reportingRole,
        product: authoredId("product", wf.productId),
      });
    }
    semanticDestinations[wf.outputDestinationId] = wf.outputDestinationRole;
    workflowProducts[wf.workflowId] = {
      productId: wf.productId,
      productName: wf.productName,
      commerceInventoryItemId: wf.commerceInventoryItemId,
      batchYieldPieces: wf.batchYieldPieces,
      outputDestinationId: wf.outputDestinationId,
    };

    const dependedOn = new Set<string>();
    for (const step of wf.steps) {
      for (const prereq of step.prerequisites) dependedOn.add(prereq);
    }
    const terminalStepKey =
      wf.steps.find((s) => !dependedOn.has(s.stepKey))?.stepKey ??
      wf.steps[wf.steps.length - 1]!.stepKey;

    const tasks: TaskDefinition[] = wf.steps.map((step) => {
      semanticTasks[`${wf.workflowId}/${step.stepKey}`] = step.semanticRole;
      const claims = step.equipmentIds.map((eqId) => claim(eqId));
      const outputs =
        step.stepKey === terminalStepKey
          ? [
              exitOutput(
                wf.productId,
                count(wf.batchYieldPieces),
                wf.outputDestinationId,
              ),
            ]
          : [];
      const chosenIds =
        step.workerIds.length > 0 ? step.workerIds : allWorkerIds;
      const workerTuple = chosenIds.map((id) =>
        authoredId("resource", id),
      ) as [ResourceId, ...ResourceId[]];
      const executor =
        step.kind === "inspect"
          ? ({ kind: "inspection" } as const)
          : step.kind === "wait"
            ? ({
                kind: "declared",
                duration: seconds(step.durationSeconds),
                evidence: "assumed",
              } as const)
            : ({
                kind: "attended",
                duration: seconds(step.durationSeconds),
                evidence: "assumed",
                workers: workerTuple,
                start: authoredId("location", step.stationId),
                finish: authoredId("location", step.stationId),
              } as const);

      return {
        key: taskKey(step.stepKey),
        prerequisites: step.prerequisites.map((p) => taskKey(p)),
        priority: 0,
        releaseAfter: seconds(0),
        executor,
        claims,
        inputs: [],
        outputs,
        releases: [],
        carriers: [],
      };
    });

    const wfDigestHex = await sha256Hex(canonicalJson(wf));
    const parsedWfDigest = parseSha256Hex(wfDigestHex);
    if (!parsedWfDigest.ok) {
      return { ok: false, message: "Failed to hash customer workflow." };
    }
    workflows.push({
      id: authoredId("workflow", wf.workflowId),
      revision: parsedWfDigest.value,
      demand: wf.outputDestinationRole === "serving" ? "order" : "production",
      tasks,
    });
  }

  const arrivalsByWorkflow = new Map<string, Map<LogicalTime, number>>();
  for (const entry of scenario.demand.arrivals) {
    const byTime = arrivalsByWorkflow.get(entry.workflowId) ?? new Map();
    const t = snapLogicalTime(entry.offsetSeconds, scenario.shiftHorizonSeconds);
    byTime.set(t, (byTime.get(t) ?? 0) + entry.batches);
    arrivalsByWorkflow.set(entry.workflowId, byTime);
  }
  const arrivals: ArrivalSource[] = [];
  for (const [workflowId, byTime] of arrivalsByWorkflow) {
    const list = [...byTime.entries()]
      .sort(([a], [b]) => a - b)
      .map(([time, quantity]) => ({ time, quantity }));
    arrivals.push({
      id: authoredId("arrival-source", `demand-${workflowId}`),
      workflow: authoredId("workflow", workflowId),
      kind: "explicit",
      arrivals: list,
    });
  }

  const sourceDigestHex = await sha256Hex(canonicalJson({ scenario, layout }));
  const parsedSourceDigest = parseSha256Hex(sourceDigestHex);
  if (!parsedSourceDigest.ok) {
    return { ok: false, message: "Failed to hash customer scenario source." };
  }

  const compiled: CompiledScenario = {
    schemaVersion: SCENARIO_SCHEMA_VERSION,
    id: authoredId("scenario", scenario.scenarioId),
    policy: DISPATCH_POLICY,
    sources: [
      {
        id: authoredId("source", `customer-scenario-${scenario.scenarioId}`),
        revision: 1,
        digest: parsedSourceDigest.value,
      },
    ],
    limits: {
      horizon: horizon.value,
      eventCap: MAX_EVENT_CAP,
    },
    products: [...productsById.values()],
    destinations: [...destinationsById.values()],
    resources,
    storages: [],
    stock: [],
    carriers: [],
    cells: [],
    workflows,
    arrivals,
    dependencies: [],
    availability,
  };

  const admitted = await admitScenario(compiled);
  if (!admitted.ok) {
    return {
      ok: false,
      message: `Scenario failed admission: ${admitted.error.map((p) => `${p.where}:${p.code}`).join("; ")}`,
    };
  }

  return {
    ok: true,
    scenario: compiled,
    scenarioDigest: admitted.value.digest,
    meta: {
      semanticDestinations,
      semanticTasks,
      equipmentRatedKw,
      staffHourlyRateMinor,
      workflowProducts,
      walkDistancesMeters: walkGraph.distancesMeters,
    },
  };
}
