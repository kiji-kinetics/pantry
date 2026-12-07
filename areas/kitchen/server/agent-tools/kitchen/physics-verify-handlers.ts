import { requireSessionExecution } from "@kiji-kinetics/agent/actors/session-execution-admission";
import { uncheckedEffect } from "@kiji-kinetics/agent-tools/tool-effect";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import {
  KitchenPhysicsRequestError,
  type KitchenPhysicsVerifyRequest,
  type KitchenToolContext,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import type {
  KitchenSimulationJob,
  KitchenSimulationQuota,
} from "@kiji-kinetics/kitchen-control-api";
import { readMemberRecord } from "@kiji-kinetics/tool-handlers/agent-tools/member-record-read";
import {
  liveDeviceMember,
  untrustedDeviceText,
  type ToolEffect,
} from "@kiji-kinetics/tool-handlers/agent-tools/session-support";
import {
  cancelKitchenSimulationJob,
  listKitchenSimulationJobs,
  readKitchenSimulationJob,
  submitKitchenSimulationJob,
} from "../../simulation/job-commands";

const KITCHEN_EXCLUDED =
  "The person sent this request with the screen chip off on Kitchen, so Kitchen is not part of it. Ask them to turn the chip on and send again.";

/** A job as the agent reads it: the title of a workflow is a person's text. */
function jobAnswer(job: KitchenSimulationJob, quota: KitchenSimulationQuota) {
  return {
    job: {
      ...job,
      target: { ...job.target, title: untrustedDeviceText(job.target.title) },
    },
    quota,
    secondsLeftThisMonth: Math.max(
      0,
      quota.monthlyWallSecondsLimit -
        quota.usedWallSeconds -
        quota.reservedWallSeconds,
    ),
  };
}

/**
 * Plan 107 Phase 4: a server MuJoCo job for the person who asked, from Portal
 * chat or Slack. A status is a read that every member may do. A submit and a
 * cancel are effects for an operator, an administrator or an owner: they
 * pass the turn's authority check with the capability `kitchen.physics.run`.
 */
export async function verifyKitchenPhysicsForEmbeddedHarness(
  context: KitchenToolContext,
  request: KitchenPhysicsVerifyRequest,
): Promise<ToolEffect<unknown>> {
  if (context.browserContext.kind === "excluded")
    throw new KitchenPhysicsRequestError(KITCHEN_EXCLUDED);
  const { env, execution, lease } = context;
  await requireSessionExecution(execution, lease);
  const { scope } = execution;

  if (request.action === "status") {
    const { jobId } = request;
    return uncheckedEffect(() =>
      readMemberRecord(context, {
        source: "recipe_workflow",
        recordId: `kitchen_physics_job:${jobId}`,
        refusal: () =>
          new KitchenPhysicsRequestError(
            "Only a member of this workspace can read a server physics job. Nothing was read. Tell the person.",
          ),
        read: async () => {
          const read = await readKitchenSimulationJob({
            scope,
            now: Date.now(),
            jobId,
          });
          if (!read.ok)
            throw new KitchenPhysicsRequestError(read.error.message);
          return {
            receiptId: jobId,
            ...jobAnswer(read.value.job, read.value.quota),
          };
        },
      }),
    );
  }

  const member = await liveDeviceMember(
    scope.database,
    scope.organisationId,
    lease,
  );
  if (member === null || member.role === "viewer")
    throw new KitchenPhysicsRequestError(
      "Only an operator, administrator or owner can start or cancel server physics. Nothing changed. Tell the person.",
    );
  const resource =
    request.action === "cancel"
      ? `job:${request.jobId}`
      : request.preset !== null
        ? `preset:${request.preset}`
        : `workflow:${request.workflowId ?? ""}`;
  return {
    kind: "effect",
    label: {
      source: "turn",
      unavailable: "server physics information-flow authority unavailable",
    },
    sink: {
      kind: "tool_effect" as const,
      destinationAuthority: lease.requestAuthority,
      capabilityId: CAPABILITY_KEYS.kitchenPhysicsRun,
      integrationAccountId: "platform",
      resourceScope: `kitchen_physics:${resource}`,
      approvalSatisfied: false,
    },
    action: { operation: "kitchen.physics.verify", arguments: request },
    refusal: (decision) => `Server physics is not authorized: ${decision}`,
    run: async () => {
      const now = Date.now();
      if (request.action === "cancel") {
        const cancelled = await cancelKitchenSimulationJob({
          env,
          scope,
          now,
          jobId: request.jobId,
        });
        if (!cancelled.ok)
          throw new KitchenPhysicsRequestError(
            `${cancelled.error.message} Nothing changed.`,
          );
        return {
          receiptId: request.jobId,
          ...jobAnswer(cancelled.value.job, cancelled.value.quota),
        };
      }
      const target =
        request.preset !== null
          ? ({
              kind: "preset",
              preset: request.preset,
              pieces: request.pieces,
            } as const)
          : ({
              kind: "workflow",
              workflowId: request.workflowId ?? "",
            } as const);
      const submitted = await submitKitchenSimulationJob({
        env,
        scope,
        now,
        actor: member.userId,
        target,
      });
      if (submitted.ok)
        return {
          receiptId: submitted.value.job.jobId,
          ...jobAnswer(submitted.value.job, submitted.value.quota),
        };
      // The same call again, after a lost process, finds its job.
      if (submitted.error.code === "simulation_job_running") {
        const { jobs, quota } = await listKitchenSimulationJobs({ scope, now });
        const active = jobs.find(
          (job) =>
            (job.state === "queued" || job.state === "running") &&
            job.target.kind === target.kind &&
            job.target.id ===
              (target.kind === "preset" ? target.preset : target.workflowId),
        );
        if (active !== undefined)
          return { receiptId: active.jobId, ...jobAnswer(active, quota) };
      }
      throw new KitchenPhysicsRequestError(
        `${submitted.error.message} No job started. Tell the person; do not submit again.`,
      );
    },
  };
}
