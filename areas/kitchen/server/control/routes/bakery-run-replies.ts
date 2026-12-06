import type { Env } from "@kiji-kinetics/kernel/env";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { controlError } from "@kiji-kinetics/control/worker/http";
import { assertNever } from "@kiji-kinetics/std";
import type { Recheck, SavedRunRefusal } from "../../bakery/saved-run";

/**
 * Checks again, before a saved-run function writes or replies, that the same
 * request is still allowed: a role can be removed while a large run uploads.
 */
export function recheckRequest(
  request: Request,
  env: Env,
  organisationIdRaw: string,
  role: "admin" | "viewer",
  mutation: boolean,
): Recheck<Response> {
  return async () => {
    const current = await authorizeOrganisationRequest(
      request,
      env,
      organisationIdRaw,
      role,
      mutation,
    );
    return current.ok ? null : current.response;
  };
}

/** The response to a refused saved-run request. */
export function savedRunRefusal(refusal: SavedRunRefusal<Response>): Response {
  switch (refusal.kind) {
    case "denied":
      return refusal.denial;
    case "invalid":
      return controlError("bakery_run_invalid", 422);
    case "payload_mismatch":
      return controlError("bakery_run_payload_mismatch", 409);
    case "artifacts_incomplete":
      return controlError("bakery_run_artifacts_incomplete", 409);
    case "agent_approval_invalid":
      return controlError("bakery_agent_save_approval_invalid", 409);
    case "not_found":
      return controlError("bakery_run_not_found", 404);
    case "preparation_not_found":
      return controlError("bakery_run_preparation_not_found", 404);
    case "artifact_not_found":
      return controlError("bakery_run_artifact_not_found", 404);
    case "artifact_mismatch":
      return controlError("bakery_run_artifact_mismatch", 409);
    case "unavailable":
      return controlError("bakery_runs_unavailable", 503);
    default:
      return assertNever(refusal);
  }
}
