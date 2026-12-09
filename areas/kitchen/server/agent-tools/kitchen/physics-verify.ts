import { hasExactKeys, isRecord } from "@kiji-kinetics/std";
import { CAPABILITY_KEYS } from "@kiji-kinetics/authority/authorization/capability-catalogue";
import { jsonSchema } from "@kiji-kinetics/agent-tools/define-tool";
import {
  KitchenPhysicsRequestError,
  defineKitchenTool,
  type KitchenPhysicsVerifyRequest,
} from "@kiji-kinetics/area-kitchen-contract/server/agent-tools/kitchen/services";
import { parseKitchenSimulationJobSubmitRequest } from "@kiji-kinetics/kitchen-control-api";

const JOB_ID = "^[a-z0-9][a-z0-9-]{0,63}$";

/**
 * Plan 107 Phase 4: physics verification on the server. A job runs longer
 * than a turn, so one tool starts it, reads it and cancels it (D17).
 */
export const kitchenPhysicsVerify = defineKitchenTool({
  name: "kitchen_physics_verify",
  description:
    "Verify the physics of a Kitchen schedule on the server, with real MuJoCo robot cells and no open browser page. " +
    "action submit starts one job for a target: pass exactly one of workflowId (from recipe_workflow_read), preset (financier or ginger-milk-tea have a robot cell) or layoutId (a saved floor layout, from kitchen_floor_layout_read) and set the others to null; pieces is the target quantity of a preset or null; set jobId to null. The answer names the job; the job runs in the background for seconds to minutes. " +
    "A layoutId job is a reach check: the engine composes the workcell around the robot-cell of that floor layout (the nearest stage is the table, the nearest station-oven and station-cooling-rack are the places, each other footprint within 2 m is an obstacle) and the arm carries a tray from the table to the oven and to the rack. A floor with no robot-cell, no stage, or no oven and no cooling rack is refused with its reason. " +
    "action status reads a job by jobId: its state (queued, running, completed, failed, cancelled, expired), its progress, how many physics summaries it stored, failedTask (the first task that failed in a completed job; for a reach check its name ends oven-loading/transfer or rack-transfer/transfer; null means each task passed) and errorDetail (the words of a fault); set workflowId, preset, layoutId and pieces to null. " +
    "action cancel stops a job that waits or runs. " +
    "A completed job stores verified summaries, so a later kitchen_schedule_run reports those steps as verified. " +
    "A workspace runs one job at a time and has a monthly limit of server seconds; a refusal names the limit. Tell the person the state and the limit plainly; do not submit again after a refusal.",
  input: jsonSchema({
    type: "object",
    properties: {
      action: { type: "string", enum: ["submit", "status", "cancel"] },
      workflowId: {
        type: ["string", "null"],
        pattern: "^[a-z0-9][a-z0-9-]{0,127}$",
      },
      preset: {
        type: ["string", "null"],
        enum: [
          "financier",
          "pie",
          "ginger-milk-tea",
          "latte",
          "bakery-shift",
          null,
        ],
      },
      layoutId: {
        type: ["string", "null"],
        pattern: "^[a-z0-9][a-z0-9-]{0,127}$",
      },
      pieces: { type: ["integer", "null"], minimum: 1, maximum: 200 },
      jobId: { type: ["string", "null"], pattern: JOB_ID },
    },
    required: ["action", "workflowId", "preset", "layoutId", "pieces", "jobId"],
    additionalProperties: false,
  }),
  decodeOnly: true,
  decode: parsePhysicsVerifyArgs,
  effect: "receipt",
  rerun: {
    kind: "any_caller",
    reason:
      "A second submit of a target whose job waits or runs returns that job; a status reads; a second cancel changes nothing.",
  },
  selection: {
    kind: "capability",
    capability: CAPABILITY_KEYS.kitchenPhysicsRun,
  },
  unavailable: "Kitchen server physics is unavailable",
  prepare: ({ verifyKitchenPhysics }) =>
    verifyKitchenPhysics === undefined
      ? undefined
      : (request) => verifyKitchenPhysics(request),
});

function parsePhysicsVerifyArgs(input: unknown): KitchenPhysicsVerifyRequest {
  const invalid = () =>
    new KitchenPhysicsRequestError(
      "kitchen_physics_verify arguments are invalid: submit takes exactly one of workflowId, preset or layoutId; status and cancel take jobId.",
    );
  if (
    !isRecord(input) ||
    !hasExactKeys(input, [
      "action",
      "workflowId",
      "preset",
      "layoutId",
      "pieces",
      "jobId",
    ])
  )
    throw invalid();
  const { action, workflowId, preset, layoutId, pieces, jobId } = input;
  const named = [workflowId, preset, layoutId].filter(
    (value) => value !== null,
  ).length;
  if (action === "status" || action === "cancel") {
    if (
      typeof jobId !== "string" ||
      !new RegExp(JOB_ID, "u").test(jobId) ||
      named !== 0 ||
      pieces !== null
    )
      throw invalid();
    return { action, jobId };
  }
  if (
    action !== "submit" ||
    jobId !== null ||
    named !== 1 ||
    (preset === null && pieces !== null)
  )
    throw invalid();
  // The same schema as the route: one target, a known preset, bounded pieces.
  const submit = parseKitchenSimulationJobSubmitRequest({
    target:
      preset !== null
        ? { kind: "preset", preset, pieces }
        : layoutId !== null
          ? { kind: "layout", layoutId }
          : { kind: "workflow", workflowId },
  });
  if (submit === null) throw invalid();
  return { action, target: submit.target };
}
