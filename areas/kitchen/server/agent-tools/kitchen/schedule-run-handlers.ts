import { lowerWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import { runFindings } from "@kiji-kinetics/bakery-workflow/findings";
import type { CompiledScenario } from "@kiji-kinetics/production-simulation";
import { PRODUCTION_EXECUTION_MANIFEST } from "@kiji-kinetics/production-simulation/execution-manifest";
import {
  compileBakeryShift,
  morningShiftRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/bakery-shift";
import {
  compileFinancierRecipe,
  financierRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/financier-production";
import {
  compileGingerBlackTeaRecipe,
  gingerBlackTeaRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-black-tea";
import {
  compileGingerMilkTeaRecipe,
  gingerMilkTeaRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/ginger-milk-tea";
import { compileLatte } from "@kiji-kinetics/production-simulation/recipes/bakery/latte";
import {
  compilePieRecipe,
  pieRecipeInput,
} from "@kiji-kinetics/production-simulation/recipes/bakery/pie";
import {
  runRecordedSchedule,
  type RecordedNativeTaskVerification,
  type RecordedScheduleReport,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import { admittedSessionOperation } from "@kiji-kinetics/agent/actors/session-execution-admission";
import {
  KitchenScheduleRequestError,
  type KitchenSchedulePreset,
  type KitchenScheduleRunRequest,
  type KitchenToolContext,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import { untrustedDeviceText } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { r2PhysicsSummaryStore } from "../../bakery/physics-summaries";
import { readCurrentWorkflow } from "../../bakery/workflow-revisions";

const KITCHEN_EXCLUDED =
  "The person sent this request with the screen chip off on Kitchen, so Kitchen is not part of it. Ask them to turn the chip on and send again.";

const MAX_VERIFICATION_DETAILS = 32;

/**
 * Pinned FR10 `persistent-rack/1` cold-rack cell definition matching the
 * Portal Wasm runtime bundle so Step 4 summaries recorded in the browser hit
 * directly during headless server schedule runs.
 */
const PINNED_FINANCIER_COLD_CELL = {
  schemaVersion: 1,
  fixture: "persistent-rack/1",
  cellId: "cold-rack-cell",
  runId: "cold-rack-cell",
  robot: "fairino-fr10",
  ingredients: { massKg: 1, forwardMm: 0, lateralMm: 0 },
  clampForceN: 100,
  timestep: 0.002,
  modelHash: "ef16fb82abdb1d3728a712fdf1828c6f00b2fc5852bbacb63ee0f10726dab34a",
  execution: {
    backend: "browser",
    controllerSourceHash:
      PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
    controllerHash: PRODUCTION_EXECUTION_MANIFEST.bundle.controllerHash,
    runtimeHash: PRODUCTION_EXECUTION_MANIFEST.bundle.runtimeHash,
  },
} as const;

const PINNED_PAN_STAGING_CELL = {
  schemaVersion: 1,
  fixture: "persistent-pan-staging/1",
  cellId: "pan-staging-cell",
  runId: "pan-staging-cell",
  robot: "fairino-fr10",
  ingredients: { massKg: 0, forwardMm: 0, lateralMm: 0 },
  clampForceN: 100,
  timestep: 0.002,
  modelHash: "324916d752b27a180ed380af1b21cdd4cd2abdf1bafcf90e871f9a759455d9f2",
  execution: {
    backend: "browser",
    controllerSourceHash:
      PRODUCTION_EXECUTION_MANIFEST.bundle.controllerSourceHash,
    controllerHash: PRODUCTION_EXECUTION_MANIFEST.bundle.controllerHash,
    runtimeHash: PRODUCTION_EXECUTION_MANIFEST.bundle.runtimeHash,
  },
} as const;

type CompiledScheduleSource = Readonly<{
  scenario: CompiledScenario;
  source: Readonly<Record<string, unknown>>;
}>;

async function compilePreset(
  preset: KitchenSchedulePreset,
  request: KitchenScheduleRunRequest,
): Promise<CompiledScheduleSource> {
  switch (preset) {
    case "financier": {
      // Load 0 uses 1 cavity as the QC sample, so N 8-cavity loads yield
      // 8 * N - 1 packed financiers.
      const pieces = request.pieces ?? 16;
      const totalLoads = Math.max(1, Math.ceil((pieces + 1) / 8));
      const waves = Math.max(1, Math.ceil(totalLoads / 12));
      const loadCount = Math.min(
        12,
        Math.max(1, Math.ceil(totalLoads / waves)),
      );
      const includeNativeCell = request.includeNativeCell !== false;
      const compiled = await compileFinancierRecipe(
        financierRecipeInput(loadCount, 2, 900, { waves }),
        includeNativeCell ? PINNED_FINANCIER_COLD_CELL : undefined,
      );
      if (!compiled.ok) {
        throw new KitchenScheduleRequestError(
          `Could not compile financier preset: ${compiled.error.code}.`,
        );
      }
      return {
        scenario: compiled.value,
        source: {
          kind: "preset",
          preset,
          piecesRequested: pieces,
          loadsPerWave: loadCount,
          waves,
          nativeCellIncluded: includeNativeCell,
        },
      };
    }
    case "pie": {
      const compiled = await compilePieRecipe(pieRecipeInput());
      if (!compiled.ok) {
        throw new KitchenScheduleRequestError(
          `Could not compile pie preset: ${compiled.error.code}.`,
        );
      }
      return {
        scenario: compiled.value,
        source: { kind: "preset", preset },
      };
    }
    case "ginger-black-tea": {
      const compiled = await compileGingerBlackTeaRecipe(
        gingerBlackTeaRecipeInput(),
      );
      if (!compiled.ok) {
        throw new KitchenScheduleRequestError(
          `Could not compile ginger-black-tea preset: ${compiled.error.code}.`,
        );
      }
      return {
        scenario: compiled.value,
        source: { kind: "preset", preset },
      };
    }
    case "ginger-milk-tea": {
      const compiled = await compileGingerMilkTeaRecipe(
        gingerMilkTeaRecipeInput(),
        PINNED_PAN_STAGING_CELL,
      );
      if (!compiled.ok) {
        throw new KitchenScheduleRequestError(
          `Could not compile ginger-milk-tea preset: ${compiled.error.code}.`,
        );
      }
      return {
        scenario: compiled.value,
        source: { kind: "preset", preset },
      };
    }
    case "latte": {
      const scenario = await compileLatte({ revision: 1, milkG: 180 });
      return {
        scenario,
        source: { kind: "preset", preset },
      };
    }
    case "bakery-shift": {
      const compiled = await compileBakeryShift(
        morningShiftRecipeInput({ nativeColdHandling: false }),
        undefined,
      );
      if (!compiled.ok) {
        throw new KitchenScheduleRequestError(
          `Could not compile bakery-shift preset: ${compiled.error.code}.`,
        );
      }
      return {
        scenario: compiled.value,
        source: { kind: "preset", preset },
      };
    }
  }
}

function formatNotVerifiedTask(task: RecordedNativeTaskVerification) {
  return {
    taskId: String(task.taskId),
    cellId: String(task.cellId),
    skill: String(task.skill),
    status: task.status,
    reason: task.reason,
    assumedDurationSeconds: task.durationSeconds,
    summaryKey: task.summaryKey,
  };
}

function formatScheduleResult(
  source: Readonly<Record<string, unknown>>,
  report: RecordedScheduleReport,
) {
  const findings = runFindings(report.view, report.scenario);
  const notVerifiedTasks = report.verification.tasks
    .filter((task) => task.status === "not_verified")
    .slice(0, MAX_VERIFICATION_DETAILS)
    .map(formatNotVerifiedTask);
  return {
    source,
    status: report.status,
    limitReached: report.limitReached,
    completedAtSeconds: report.completedAtSeconds,
    horizonSeconds: report.horizonSeconds,
    deadlineSeconds: report.deadlineSeconds,
    meetsDeadline: report.meetsDeadline,
    deadlineMarginSeconds: report.deadlineMarginSeconds,
    ordersCompleted: report.ordersCompleted,
    ordersTotal: report.ordersTotal,
    outputs: report.reported.map((entry) => ({
      destination: String(entry.destination),
      role: entry.role,
      product: String(entry.product),
      unit: entry.unit,
      amount: entry.amount,
    })),
    bottlenecks: report.bottlenecks,
    findings,
    verification: {
      allNativeTasksVerified: report.verification.unverifiedNativeTasks === 0,
      verifiedNativeTasks: report.verification.verifiedNativeTasks,
      unverifiedNativeTasks: report.verification.unverifiedNativeTasks,
      notVerifiedTasks,
      verifiedSummaryKeys: report.verification.summaryKeysUsed,
      assumedInspections: report.verification.assumedInspections.length,
    },
  };
}

/**
 * Refactor 16 Step 10: runs a Kitchen recipe or applied workflow schedule on
 * the server with no open browser page. Works from Slack and Portal chat under
 * live membership, capability, and IFC checks.
 */
export function runKitchenScheduleForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenScheduleRunRequest,
): Promise<unknown> {
  if (context.browserContext.kind === "excluded") {
    return Promise.reject(new KitchenScheduleRequestError(KITCHEN_EXCLUDED));
  }
  const { env, execution, lease } = context;
  const { scope } = execution;
  const recordId =
    request.workflowId !== null
      ? `kitchen_schedule:${request.workflowId}`
      : `kitchen_schedule:preset:${request.preset ?? "unknown"}`;

  return readMemberRecord(context, {
    source: "recipe_workflow",
    recordId,
    refusal: () =>
      new KitchenScheduleRequestError(
        "Only a member of this workspace can run a Kitchen schedule. Nothing ran. Tell the person.",
      ),
    read: async () => {
      let target: CompiledScheduleSource;
      if (request.workflowId !== null) {
        const current = await readCurrentWorkflow(
          env,
          scope.database,
          scope.organisationId,
          request.workflowId,
        );
        if (current === null) {
          throw new KitchenScheduleRequestError(
            "That recipe has no applied workflow. Call recipe_workflow_read with null for the list, or pass a preset.",
          );
        }
        target = {
          scenario: lowerWorkflowDocument(current.document),
          source: {
            kind: "workflow",
            workflowId: request.workflowId,
            title: untrustedDeviceText(current.document.title),
            revision: current.receipt.revision,
            digest: current.receipt.digest,
          },
        };
      } else if (request.preset !== null) {
        target = await compilePreset(request.preset, request);
      } else {
        throw new KitchenScheduleRequestError(
          "Give either workflowId or preset, and set the other to null.",
        );
      }

      const summaryStore = r2PhysicsSummaryStore(
        env,
        scope.organisationId,
        admittedSessionOperation(
          execution,
          lease,
          env.ARCHIVE.get.bind(env.ARCHIVE),
        ),
      );
      const ran = await runRecordedSchedule(target.scenario, {
        summaryStore,
        deadlineSeconds: request.deadlineSeconds,
        horizonSeconds: request.horizonSeconds,
      });
      if (!ran.ok) {
        throw new KitchenScheduleRequestError(
          `The schedule could not run (${ran.error.kind}). Nothing changed.`,
        );
      }
      return formatScheduleResult(target.source, ran.value);
    },
  });
}
