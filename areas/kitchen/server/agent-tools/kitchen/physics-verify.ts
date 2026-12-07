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
    "action submit starts one job for a target: pass workflowId (from recipe_workflow_read) or preset (financier or ginger-milk-tea have a robot cell) and set the other to null; pieces is the target quantity of a preset or null; set jobId to null. The answer names the job; the job runs in the background for seconds to minutes. " +
    "action status reads a job by jobId: its state (queued, running, completed, failed, cancelled, expired), its progress and how many physics summaries it stored; set workflowId, preset and pieces to null. " +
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
      pieces: { type: ["integer", "null"], minimum: 1, maximum: 200 },
      jobId: { type: ["string", "null"], pattern: JOB_ID },
    },
    required: ["action", "workflowId", "preset", "pieces", "jobId"],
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
      "kitchen_physics_verify arguments are invalid: submit takes one of workflowId or preset; status and cancel take jobId.",
    );
  if (
    !isRecord(input) ||
    !hasExactKeys(input, ["action", "workflowId", "preset", "pieces", "jobId"])
  )
    throw invalid();
  const { action, workflowId, preset, pieces, jobId } = input;
  if (action === "status" || action === "cancel") {
    if (
      typeof jobId !== "string" ||
      !new RegExp(JOB_ID, "u").test(jobId) ||
      workflowId !== null ||
      preset !== null ||
      pieces !== null
    )
      throw invalid();
    return { action, jobId };
  }
  if (action !== "submit" || jobId !== null) throw invalid();
  // The same schema as the route: one target, a known preset, bounded pieces.
  const submit = parseKitchenSimulationJobSubmitRequest({
    target:
      preset !== null && workflowId === null
        ? { kind: "preset", preset, pieces }
        : { kind: "workflow", workflowId },
  });
  if (submit === null || (preset === null && pieces !== null)) throw invalid();
  return submit.target.kind === "preset"
    ? {
        action,
        workflowId: null,
        preset: submit.target.preset,
        pieces: submit.target.pieces,
      }
    : {
        action,
        workflowId: submit.target.workflowId,
        preset: null,
        pieces: null,
      };
}
