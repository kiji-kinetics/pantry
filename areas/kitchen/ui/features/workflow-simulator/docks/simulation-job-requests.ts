import {
  parseKitchenSimulationJobListResponse,
  parseKitchenSimulationJobRecordingResponse,
  parseKitchenSimulationJobResponse,
  type KitchenSimulationJobListResponse,
  type KitchenSimulationJobRecordingResponse,
  type KitchenSimulationJobResponse,
  type KitchenSimulationJobTarget,
} from "@kiji-kinetics/kitchen-control-api";
import {
  controlMutation,
  controlRead,
} from "@kiji-kinetics/control/portal/control-client";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { isRecord } from "@kiji-kinetics/std";

const JOBS = "kitchen/simulation-jobs";

export async function readSimulationJobs(
  organisationId: string,
  signal?: AbortSignal,
): Promise<KitchenSimulationJobListResponse> {
  const parsed = parseKitchenSimulationJobListResponse(
    await controlRead(controlPath(organisationId, JOBS), signal),
  );
  if (parsed === null) throw new Error("The server jobs are not readable.");
  return parsed;
}

export async function submitSimulationJob(
  organisationId: string,
  target: KitchenSimulationJobTarget,
  idempotencyKey: string,
): Promise<KitchenSimulationJobResponse | null> {
  return parseKitchenSimulationJobResponse(
    await controlMutation(
      controlPath(organisationId, JOBS),
      "POST",
      { target },
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}

export async function cancelSimulationJob(
  organisationId: string,
  jobId: string,
  idempotencyKey: string,
): Promise<KitchenSimulationJobResponse | null> {
  return parseKitchenSimulationJobResponse(
    await controlMutation(
      controlPath(organisationId, `${JOBS}/${jobId}/cancel`),
      "POST",
      {},
      undefined,
      { kind: "prepared", idempotencyKey },
    ),
  );
}

export async function saveSimulationRun(
  organisationId: string,
  jobId: string,
  name: string,
  idempotencyKey: string,
): Promise<string | null> {
  const raw = await controlMutation(
    controlPath(organisationId, `${JOBS}/${jobId}/save`),
    "POST",
    { name },
    undefined,
    { kind: "prepared", idempotencyKey },
  );
  return isRecord(raw) &&
    isRecord(raw.snapshot) &&
    typeof raw.snapshot.name === "string"
    ? raw.snapshot.name
    : null;
}

export async function readSimulationRecording(
  organisationId: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<KitchenSimulationJobRecordingResponse> {
  const parsed = parseKitchenSimulationJobRecordingResponse(
    await controlRead(
      controlPath(organisationId, `${JOBS}/${jobId}/recording`),
      signal,
    ),
  );
  if (parsed === null) throw new Error("The recording is not readable.");
  return parsed;
}

export async function readSimulationArtifact(
  organisationId: string,
  jobId: string,
  digest: string,
): Promise<string> {
  const raw = await controlRead(
    controlPath(organisationId, `${JOBS}/${jobId}/artifacts/${digest}`),
  );
  if (!isRecord(raw) || typeof raw.content !== "string")
    throw new Error("The recording artifact is not readable.");
  return raw.content;
}
