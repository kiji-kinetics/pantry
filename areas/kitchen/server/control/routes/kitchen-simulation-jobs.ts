import { parseKitchenSimulationJobSubmitRequest } from "@kiji-kinetics/kitchen-control-api";
import { admitControlMutation } from "@kiji-kinetics/control/worker/admission/control-mutation";
import { authorizeOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import {
  controlError,
  controlJson,
  readJsonRecord,
} from "@kiji-kinetics/control/worker/http";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  cancelKitchenSimulationJob,
  listKitchenSimulationJobs,
  readKitchenSimulationArtifact,
  readKitchenSimulationJob,
  readKitchenSimulationRecording,
  saveKitchenSimulationRun,
  submitKitchenSimulationJob,
  type SimulationJobError,
} from "../../simulation/job-commands";
import { respondSavedKitchenRecord } from "./kitchen-scenarios";

/**
 * Plan 107 (Phase 4): the server MuJoCo jobs of the Kitchen simulation.
 *
 * GET  /v1/control/organisations/:id/kitchen/simulation-jobs
 * POST /v1/control/organisations/:id/kitchen/simulation-jobs
 * GET  /v1/control/organisations/:id/kitchen/simulation-jobs/:jobId
 * POST /v1/control/organisations/:id/kitchen/simulation-jobs/:jobId/cancel
 * POST /v1/control/organisations/:id/kitchen/simulation-jobs/:jobId/save
 * GET  /v1/control/organisations/:id/kitchen/simulation-jobs/:jobId/recording
 * GET  /v1/control/organisations/:id/kitchen/simulation-jobs/:jobId/artifacts/:digest
 *
 * Every member reads a job and its recording; an operator, an administrator
 * or an owner starts and cancels one and saves its run.
 */
type KitchenSimulationJobRoute = Readonly<{
  kind: "kitchenSimulationJobs";
  organisationIdRaw: string;
  target:
    | Readonly<{ kind: "jobs" }>
    | Readonly<{ kind: "job"; jobId: string }>
    | Readonly<{ kind: "cancel"; jobId: string }>
    | Readonly<{ kind: "save"; jobId: string }>
    | Readonly<{ kind: "recording"; jobId: string }>
    | Readonly<{ kind: "artifact"; jobId: string; digest: string }>;
}>;

const ROUTE_PATTERN =
  /^\/v1\/control\/organisations\/([^/]+)\/kitchen\/simulation-jobs(?:\/([a-z0-9][a-z0-9-]{0,63})(?:\/(cancel|save|recording|artifacts\/[0-9a-f]{64}))?)?$/u;

export function matchKitchenSimulationJobRoute(
  pathname: string,
): KitchenSimulationJobRoute | null {
  const match = ROUTE_PATTERN.exec(pathname);
  if (match === null) return null;
  const [, organisationIdRaw = "", jobId, action] = match;
  const route = (target: KitchenSimulationJobRoute["target"]) =>
    ({ kind: "kitchenSimulationJobs", organisationIdRaw, target }) as const;
  if (jobId === undefined) return route({ kind: "jobs" });
  if (action === undefined) return route({ kind: "job", jobId });
  if (action === "cancel" || action === "save" || action === "recording")
    return route({ kind: action, jobId });
  return route({
    kind: "artifact",
    jobId,
    digest: action.slice("artifacts/".length),
  });
}

/** The status of each refusal: a limit is 429, an absent record is 404. */
function statusOf(code: SimulationJobError["code"]): number {
  switch (code) {
    case "simulation_job_running":
    case "simulation_quota_exhausted":
      return 429;
    case "simulation_target_not_found":
    case "simulation_job_not_found":
    case "simulation_recording_missing":
      return 404;
    case "simulation_job_ended":
      return 409;
    case "simulation_unavailable":
      return 503;
    case "simulation_target_invalid":
    case "physics_no_native_cell":
    case "physics_cell_unknown":
      return 422;
  }
}

function refusal(error: SimulationJobError): Response {
  return controlJson(
    { ok: false, error: error.code, message: error.message },
    statusOf(error.code),
  );
}

export async function handleKitchenSimulationJobRoute(
  request: Request,
  env: Env,
  route: KitchenSimulationJobRoute,
): Promise<Response> {
  const { target, organisationIdRaw } = route;
  const mutation = request.method === "POST";
  const writes = target.kind === "cancel" || target.kind === "save";
  if (
    (mutation && target.kind !== "jobs" && !writes) ||
    (!mutation && (request.method !== "GET" || writes))
  )
    return controlError("method_not_allowed", 405);
  const authorized = await authorizeOrganisationRequest(
    request,
    env,
    organisationIdRaw,
    mutation ? "operator" : "viewer",
    mutation,
  );
  if (!authorized.ok) return authorized.response;
  const scope = authorized.executionScope;
  const now = Date.now();
  const base = `/v1/control/organisations/${authorized.organisationId}/kitchen/simulation-jobs`;

  if (target.kind === "jobs" && mutation) {
    const body = await readJsonRecord(request);
    const submit = body.ok
      ? parseKitchenSimulationJobSubmitRequest(body.value)
      : null;
    if (!body.ok || submit === null)
      return controlError("simulation_target_invalid", 422);
    const admitted = await admitControlMutation({
      request,
      authorized,
      body: body.value,
      boundary: "unversioned",
      route: base,
      operation: "kitchen.simulation_job.submit",
    });
    if (admitted instanceof Response) return admitted;
    const submitted = await submitKitchenSimulationJob({
      env,
      scope,
      now,
      actor: authorized.authenticated.session.userId,
      target: submit.target,
    });
    return respondSavedKitchenRecord(authorized, admitted, submitted, statusOf);
  }
  if (target.kind === "jobs")
    return controlJson({
      ok: true,
      ...(await listKitchenSimulationJobs({ scope, now })),
    });
  if (target.kind === "cancel") {
    const body = await readJsonRecord(request);
    if (!body.ok) return controlError("simulation_job_not_found", 422);
    const admitted = await admitControlMutation({
      request,
      authorized,
      body: body.value,
      boundary: "unversioned",
      route: `${base}/${target.jobId}/cancel`,
      operation: "kitchen.simulation_job.cancel",
    });
    if (admitted instanceof Response) return admitted;
    const cancelled = await cancelKitchenSimulationJob({
      env,
      scope,
      now,
      jobId: target.jobId,
    });
    return respondSavedKitchenRecord(authorized, admitted, cancelled, statusOf);
  }
  if (target.kind === "save") {
    const body = await readJsonRecord(request);
    if (!body.ok) return controlError("simulation_recording_missing", 422);
    const admitted = await admitControlMutation({
      request,
      authorized,
      body: body.value,
      boundary: "unversioned",
      route: `${base}/${target.jobId}/save`,
      operation: "kitchen.simulation_job.save",
    });
    if (admitted instanceof Response) return admitted;
    const saved = await saveKitchenSimulationRun({
      env,
      scope,
      actor: authorized.authenticated.session.userId,
      jobId: target.jobId,
      name: body.value.name,
    });
    return respondSavedKitchenRecord(authorized, admitted, saved, statusOf);
  }
  if (target.kind === "job") {
    const job = await readKitchenSimulationJob({
      scope,
      now,
      jobId: target.jobId,
    });
    return job.ok
      ? controlJson({ ok: true, ...job.value })
      : refusal(job.error);
  }
  if (target.kind === "recording") {
    const recording = await readKitchenSimulationRecording({
      env,
      scope,
      jobId: target.jobId,
    });
    return recording.ok
      ? controlJson({ ok: true, jobId: target.jobId, ...recording.value })
      : refusal(recording.error);
  }
  const artifact = await readKitchenSimulationArtifact({
    env,
    scope,
    jobId: target.jobId,
    digest: target.digest,
  });
  if (artifact === null)
    return controlError("simulation_recording_missing", 404);
  // An artifact is text that its digest names: a recording pack or a checkpoint.
  return controlJson({
    ok: true,
    digest: target.digest,
    content: await artifact.text(),
  });
}
