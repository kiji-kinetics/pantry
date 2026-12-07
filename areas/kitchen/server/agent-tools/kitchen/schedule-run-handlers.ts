import { lowerWorkflowDocument } from "@kiji-kinetics/bakery-workflow";
import { runFindings } from "@kiji-kinetics/bakery-workflow/findings";
import {
  runRecordedSchedule,
  type RecordedNativeTaskVerification,
  type RecordedScheduleReport,
} from "@kiji-kinetics/production-simulation/recorded-execution";
import { admittedSessionOperation } from "@kiji-kinetics/agent/actors/session-execution-admission";
import {
  KitchenScheduleRequestError,
  type KitchenScheduleRunRequest,
  type KitchenToolContext,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import { untrustedDeviceText } from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import { r2PhysicsSummaryStore } from "../../bakery/physics-summaries";
import {
  compileSchedulePreset,
  type CompiledScheduleSource,
} from "../../bakery/schedule-target";
import { readCurrentWorkflow } from "../../bakery/workflow-revisions";

const KITCHEN_EXCLUDED =
  "The person sent this request with the screen chip off on Kitchen, so Kitchen is not part of it. Ask them to turn the chip on and send again.";

const MAX_VERIFICATION_DETAILS = 32;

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
  const verified = report.verification.tasks.filter(
    (task) => task.status === "verified",
  );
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
      // Who measured each verified step: a server job or a person's browser.
      verifiedOnServer: verified.filter(
        (task) => task.provenance === "container_verified",
      ).length,
      reportedByBrowser: verified.filter(
        (task) => task.provenance === "browser_reported",
      ).length,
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
        const compiled = await compileSchedulePreset(request.preset, request);
        if (!compiled.ok) throw new KitchenScheduleRequestError(compiled.error);
        target = compiled.value;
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
