import type { ApplianceName } from "@kiji-kinetics/bakery-model/bakery-appliance-protocol";
import type {
  BatchProgram,
  CompiledScenario,
  Provenance,
  ResourceDefinition,
  TaskDefinition,
  TaskExecutor,
} from "../../scenario.ts";
import type { OvenRunSource } from "../../runs/oven-run-file.ts";
import {
  applianceTaskRisk,
  type ExecutedApplianceTaskRecord,
  type RecipeApplianceExecutionReport,
} from "./appliance-execution.ts";
import { seconds } from "./scenario-builder.ts";

/** Minimum rework or thermal stabilization allowance added when a MuJoCo check fails. */
const RISK_REWORK_MIN_SECONDS = 30;
/** Fractional rework allowance of a task's declared duration when a MuJoCo check fails. */
const RISK_REWORK_FRACTION = 0.15;

type ApplianceScheduleAdjustment = Readonly<{
  workflowId: string;
  taskKey: string;
  appliance: ApplianceName;
  declaredSeconds: number;
  updatedSeconds: number;
  deltaSeconds: number;
  simulatedSeconds: number;
  recoveryDelaySeconds: number;
  atRisk: boolean;
  reason: string;
  checkpointDigest: string;
}>;

export type ApplianceScheduleFeedbackResult = Readonly<{
  scenario: CompiledScenario;
  adjustments: readonly ApplianceScheduleAdjustment[];
  /** Number of tasks whose evidence upgraded from assumed to model. */
  calibratedTaskCount: number;
  totalDeltaSeconds: number;
  atRiskCount: number;
  changed: boolean;
}>;

type AggregatedRecord = Readonly<{
  appliance: ApplianceName;
  maxSimulatedSeconds: number;
  maxRecoveryDelaySeconds: number;
  atRisk: boolean;
  reason: string;
  checkpointDigest: string;
}>;

function aggregateByWorkflowTask(
  records: readonly ExecutedApplianceTaskRecord[],
): ReadonlyMap<string, AggregatedRecord> {
  const byKey = new Map<string, AggregatedRecord>();
  for (const record of records) {
    const key = `${record.workflowId}/${record.taskKey}`;
    const risk = applianceTaskRisk(record);
    const faultRestoreSeconds =
      record.faultRestore !== undefined
        ? Math.ceil(
            record.faultRestore.faultSimulatedSeconds +
              record.faultRestore.restoredSimulatedSeconds,
          )
        : 0;
    const recoveryDelaySeconds =
      faultRestoreSeconds +
      Math.ceil((record.cascadeShiftedByUs ?? 0) / 1_000_000);
    const reason =
      risk !== null
        ? risk.reason
        : record.coupledPhysics.inspectionDecision.rationale;
    const prev = byKey.get(key);
    if (prev === undefined) {
      byKey.set(key, {
        appliance: record.appliance,
        maxSimulatedSeconds: record.simulatedSeconds,
        maxRecoveryDelaySeconds: recoveryDelaySeconds,
        atRisk: risk !== null,
        reason,
        checkpointDigest: record.checkpointDigest,
      });
    } else {
      byKey.set(key, {
        appliance: prev.appliance,
        maxSimulatedSeconds: Math.max(
          prev.maxSimulatedSeconds,
          record.simulatedSeconds,
        ),
        maxRecoveryDelaySeconds: Math.max(
          prev.maxRecoveryDelaySeconds,
          recoveryDelaySeconds,
        ),
        atRisk: prev.atRisk || risk !== null,
        reason: prev.atRisk ? prev.reason : reason,
        checkpointDigest: record.checkpointDigest,
      });
    }
  }
  return byKey;
}

function targetDurationSeconds(
  declaredSeconds: number,
  agg: AggregatedRecord,
): number {
  const physicsFloor = Math.max(
    declaredSeconds,
    Math.ceil(agg.maxSimulatedSeconds),
  );
  const reworkAllowance = agg.atRisk
    ? Math.max(
        RISK_REWORK_MIN_SECONDS,
        Math.round(declaredSeconds * RISK_REWORK_FRACTION),
      )
    : 0;
  return Math.round(
    physicsFloor + agg.maxRecoveryDelaySeconds + reworkAllowance,
  );
}

function upgradeEvidence(evidence: Provenance): Provenance {
  return evidence === "measured" ? "measured" : "model";
}

function updateTimedExecutor(
  executor: TaskExecutor,
  updatedSeconds: number,
): TaskExecutor {
  const nextDuration = seconds(updatedSeconds);
  switch (executor.kind) {
    case "declared":
      return {
        ...executor,
        duration: nextDuration,
        evidence: upgradeEvidence(executor.evidence),
      };
    case "attended":
      return {
        ...executor,
        duration: nextDuration,
        evidence: upgradeEvidence(executor.evidence),
      };
    case "after-inspection":
      return {
        ...executor,
        work: {
          ...executor.work,
          duration: nextDuration,
          evidence: upgradeEvidence(executor.work.evidence),
        },
      };
    case "batch":
    case "inspection":
    case "native":
      return executor;
  }
}

function declaredDurationSeconds(executor: TaskExecutor): number | null {
  switch (executor.kind) {
    case "declared":
    case "attended":
      return Math.round(executor.duration / 1_000_000);
    case "after-inspection":
      return Math.round(executor.work.duration / 1_000_000);
    case "batch":
    case "inspection":
    case "native":
      return null;
  }
}

function executorEvidence(
  executor: TaskExecutor,
): "model" | "measured" | "assumed" | null {
  switch (executor.kind) {
    case "declared":
    case "attended":
      return executor.evidence;
    case "after-inspection":
      return executor.work.evidence;
    case "batch":
    case "inspection":
    case "native":
      return null;
  }
}

/**
 * Feeds executed MuJoCo appliance physics outcomes (simulated minimums, fault
 * recovery delays, and rework margins for at-risk checks) back into a
 * `CompiledScenario`, upgrading affected task provenance from `assumed` to
 * `model`.
 */
export function applyApplianceFeedbackToScenario(
  scenario: CompiledScenario,
  report: RecipeApplianceExecutionReport,
): ApplianceScheduleFeedbackResult {
  const aggregated = aggregateByWorkflowTask(report.records);
  if (aggregated.size === 0) {
    return {
      scenario,
      adjustments: [],
      calibratedTaskCount: 0,
      totalDeltaSeconds: 0,
      atRiskCount: 0,
      changed: false,
    };
  }

  const adjustments: ApplianceScheduleAdjustment[] = [];
  let calibratedTaskCount = 0;
  let totalDeltaSeconds = 0;
  let atRiskCount = 0;
  const batchProgramTargets = new Map<
    string,
    Readonly<{
      resourceId: string;
      programId: string;
      workflowId: string;
      taskKey: string;
      agg: AggregatedRecord;
    }>
  >();

  const workflows = scenario.workflows.map((wf) => {
    let wfChanged = false;
    const tasks: TaskDefinition[] = wf.tasks.map((task) => {
      const agg = aggregated.get(`${wf.id}/${task.key}`);
      if (agg === undefined) return task;

      if (task.executor.kind === "batch") {
        batchProgramTargets.set(
          `${task.executor.resource}/${task.executor.program}`,
          {
            resourceId: task.executor.resource,
            programId: task.executor.program,
            workflowId: wf.id,
            taskKey: task.key,
            agg,
          },
        );
        return task;
      }

      const declaredS = declaredDurationSeconds(task.executor);
      if (declaredS === null) return task;
      const updatedS = targetDurationSeconds(declaredS, agg);
      const deltaS = updatedS - declaredS;
      const priorEvidence = executorEvidence(task.executor);
      const evidenceUpgraded = priorEvidence === "assumed";
      if (deltaS === 0 && !evidenceUpgraded) return task;

      wfChanged = true;
      if (evidenceUpgraded) calibratedTaskCount += 1;
      if (deltaS > 0 || agg.atRisk) {
        totalDeltaSeconds += deltaS;
        if (agg.atRisk) atRiskCount += 1;
        adjustments.push({
          workflowId: wf.id,
          taskKey: task.key,
          appliance: agg.appliance,
          declaredSeconds: declaredS,
          updatedSeconds: updatedS,
          deltaSeconds: deltaS,
          simulatedSeconds: agg.maxSimulatedSeconds,
          recoveryDelaySeconds: agg.maxRecoveryDelaySeconds,
          atRisk: agg.atRisk,
          reason: agg.reason,
          checkpointDigest: agg.checkpointDigest,
        });
      }
      return {
        ...task,
        executor: updateTimedExecutor(task.executor, updatedS),
      };
    });
    return wfChanged ? { ...wf, tasks } : wf;
  });

  let resourcesChanged = false;
  const resources: ResourceDefinition[] = scenario.resources.map((resource) => {
    if (resource.kind !== "batch") return resource;
    let programsChanged = false;
    const programs: BatchProgram[] = resource.programs.map((program) => {
      const target = batchProgramTargets.get(`${resource.id}/${program.id}`);
      if (target === undefined) return program;
      const declaredS = Math.round(program.duration / 1_000_000);
      const updatedS = targetDurationSeconds(declaredS, target.agg);
      const deltaS = updatedS - declaredS;
      const evidenceUpgraded = program.evidence === "assumed";
      if (deltaS === 0 && !evidenceUpgraded) return program;
      programsChanged = true;
      if (evidenceUpgraded) calibratedTaskCount += 1;
      if (deltaS > 0 || target.agg.atRisk) {
        totalDeltaSeconds += deltaS;
        if (target.agg.atRisk) atRiskCount += 1;
        adjustments.push({
          workflowId: target.workflowId,
          taskKey: target.taskKey,
          appliance: target.agg.appliance,
          declaredSeconds: declaredS,
          updatedSeconds: updatedS,
          deltaSeconds: deltaS,
          simulatedSeconds: target.agg.maxSimulatedSeconds,
          recoveryDelaySeconds: target.agg.maxRecoveryDelaySeconds,
          atRisk: target.agg.atRisk,
          reason: target.agg.reason,
          checkpointDigest: target.agg.checkpointDigest,
        });
      }
      return {
        ...program,
        duration: seconds(updatedS),
        evidence: program.evidence === "measured" ? "measured" : "model",
      };
    });
    if (!programsChanged) return resource;
    resourcesChanged = true;
    return { ...resource, programs };
  });

  const changed = adjustments.length > 0 || calibratedTaskCount > 0;
  const nextScenario: CompiledScenario = changed
    ? {
        ...scenario,
        workflows,
        resources: resourcesChanged ? resources : scenario.resources,
      }
    : scenario;

  return {
    scenario: nextScenario,
    adjustments,
    calibratedTaskCount,
    totalDeltaSeconds,
    atRiskCount,
    changed,
  };
}

/**
 * Returns a fresh `OvenRunSource` whose schedule incorporates MuJoCo appliance
 * physics feedback, or `null` for saved snapshots.
 */
export function applyApplianceFeedbackToSource(
  source: OvenRunSource,
  report: RecipeApplianceExecutionReport,
): Readonly<{
  source: OvenRunSource;
  feedback: ApplianceScheduleFeedbackResult;
}> | null {
  if (source.kind === "snapshot") return null;
  const feedback = applyApplianceFeedbackToScenario(source.scenario, report);
  switch (source.kind) {
    case "recipe":
      return {
        source: { ...source, scenario: feedback.scenario },
        feedback,
      };
    case "native-recipe":
      return {
        source: { ...source, scenario: feedback.scenario },
        feedback,
      };
    case "definition":
      return {
        source: { ...source, scenario: feedback.scenario },
        feedback,
      };
    case "scheduled-gantry":
    case "logistics":
      return {
        source: { ...source, scenario: feedback.scenario },
        feedback,
      };
  }
}
