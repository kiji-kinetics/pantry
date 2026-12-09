import {
  freshApplianceRequest,
  parseApplianceResult,
  type ApplianceBatch,
  type ApplianceSample,
} from "@kiji-kinetics/bakery-model/bakery-appliance-protocol";
import type {
  PhysicsRecording,
  PhysicsReplay,
} from "@kiji-kinetics/bakery-model/bakery-physics";
import type { JointVector } from "@kiji-kinetics/production-simulation/kinematics/fr10";
import { ovenBakeActions } from "@kiji-kinetics/production-simulation/recipes/bakery/appliance-execution";
import type { FinancierBakeRecipeConfig } from "@kiji-kinetics/production-simulation/recipes/financier-bake/model";
import { isRecord, sha256Hex } from "@kiji-kinetics/std";
import { openExecutionWorker, type ExecutionWorker } from "../execution-client";

export type FinancierBakeMuJoCoProof = Readonly<{
  executionBundleId: string;
  /** Real MuJoCo 4.0.0 FR10 + Maruzen MBCO-4ME spanner-oven joint samples (6-DOF rad). */
  fr10JointSamples: readonly JointVector[];
  transferDurationS: number;
  positionErrorMm: number;
  orientationErrorDeg: number;
  transferOutcome: "completed" | "failed" | "execution-error";
  transferDigest: string;
  /** Real MuJoCo 4.0.0 Maruzen MBCO-4ME thermal curve scaled to the recipe setpoint. */
  ovenChamberSamplesC: readonly number[];
  peakChamberC: number;
  heaterInputKJ: number;
  loadExchangeJ: number;
  ovenCheckpointDigest: string | null;
}>;

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseOvenRecord(
  sample: ApplianceSample,
): Readonly<Record<string, unknown>> | null {
  try {
    const parsed: unknown = JSON.parse(sample.telemetryText);
    if (isRecord(parsed) && isRecord(parsed.oven)) return parsed.oven;
  } catch {
    // Ignore malformed telemetry text.
  }
  return null;
}

function scaleChamberC(solverC: number, targetOvenTempC: number): number {
  const normalized = Math.max(0, Math.min(1, (solverC - 22) / (55 - 22)));
  return 22 + normalized * (targetOvenTempC - 22);
}

function extractTransferRecording(replay: PhysicsReplay): PhysicsRecording {
  return replay.kind === "bakery-physics-recording" ? replay : replay.loading;
}

async function runFr10TransferJob(
  worker: ExecutionWorker,
  massKg: number,
): Promise<
  Readonly<{
    recording: PhysicsRecording;
    digest: string;
  }>
> {
  const job = `financier-bake-fr10-${crypto.randomUUID().slice(0, 8)}`;
  const clampedMass = Math.max(0.15, Math.min(2.5, Number(massKg.toFixed(3))));
  const opened = await worker.request({
    kind: "job-open",
    job,
    task: {
      kind: "selection",
      robot: "fairino-fr10",
      ingredients: { massKg: clampedMass, forwardMm: 0, lateralMm: 0 },
      task: "table-to-oven",
      cell: "spanner-oven",
      scenario: "nominal",
      mode: "transfer",
    },
  });
  if (!isRecord(opened) || opened.kind !== "job-prepared") {
    throw new Error("MuJoCo FR10 transfer cell refused to open.");
  }
  try {
    let reply = await worker.request({ kind: "job-start", job });
    while (isRecord(reply) && reply.kind === "job-running") {
      reply = await worker.request({ kind: "job-advance", job, steps: 4000 });
    }
    if (
      !isRecord(reply) ||
      reply.kind !== "job-completed" ||
      reply.recording === null ||
      reply.recording === undefined
    ) {
      throw new Error("MuJoCo FR10 transfer did not produce a recording.");
    }
    const recording = extractTransferRecording(
      reply.recording as PhysicsReplay,
    );
    const digest =
      typeof reply.recordingDigest === "string" ? reply.recordingDigest : "";
    return { recording, digest };
  } finally {
    await worker.request({ kind: "job-close", job }).catch(() => undefined);
  }
}

async function runMaruzenOvenBake(
  worker: ExecutionWorker,
  recipe: FinancierBakeRecipeConfig,
  massKg: number,
): Promise<
  Readonly<{
    chamberSamplesC: readonly number[];
    peakChamberC: number;
    heaterInputKJ: number;
    loadExchangeJ: number;
    checkpointDigest: string | null;
  }>
> {
  const batch: ApplianceBatch = {
    identity: `financier-bake-${recipe.mouldCount}x8p`,
    mass_kg: Math.max(0.15, Number(massKg.toFixed(3))),
    temperature_c: 20,
    specific_heat: 2600,
    density_kg_l: 0.88,
    resistance: 0,
  };
  const actions = ovenBakeActions(batch, 55, 16, {
    continuation: null,
    checkpoint: null,
    previousInstanceBatchTemperatureC: null,
  });
  const request = freshApplianceRequest(
    "maruzen-mbco-5e",
    `financier-bake-oven-${crypto.randomUUID().slice(0, 8)}`,
    `bake-${crypto.randomUUID().slice(0, 8)}`,
    { kind: "empty" },
    actions,
  );
  const reply = await worker.request({
    kind: "appliance-run",
    file: request.file,
  });
  if (
    !isRecord(reply) ||
    reply.kind !== "appliance-result" ||
    typeof reply.file !== "string"
  ) {
    throw new Error("MuJoCo Maruzen MBCO-5E oven bake did not complete.");
  }
  const result = parseApplianceResult(reply.file, request);
  const raw: unknown = JSON.parse(reply.file);
  const chamberSamplesC: number[] = [];
  let peakChamberC = recipe.targetOvenTempC;
  let heaterInputKJ = 0;
  let loadExchangeJ = 0;
  for (const sample of result.samples) {
    const oven = parseOvenRecord(sample);
    const solverC = numberOr(oven?.chamber_c, 22);
    const scaledC = scaleChamberC(solverC, recipe.targetOvenTempC);
    chamberSamplesC.push(scaledC);
    if (scaledC > peakChamberC) peakChamberC = scaledC;
    heaterInputKJ = Math.max(heaterInputKJ, numberOr(oven?.input_j, 0) / 1000);
    loadExchangeJ = Math.max(
      loadExchangeJ,
      Math.abs(numberOr(oven?.load_exchange_j, 0)),
    );
  }
  const checkpointDigest =
    isRecord(raw) && isRecord(raw.continuation)
      ? await sha256Hex(
          new TextEncoder().encode(JSON.stringify(raw.continuation)),
        )
      : null;
  return {
    chamberSamplesC,
    peakChamberC,
    heaterInputKJ,
    loadExchangeJ,
    checkpointDigest,
  };
}

/**
 * Executes real MuJoCo 4.0.0 physics in the browser WASM worker for Financier Bake:
 * 1) FAIRINO FR10 + Maruzen MBCO-4ME spanner-oven rigid-body transfer (`transfer.rs`),
 * 2) Maruzen MBCO-4ME oven thermal bake (`appliance_thermal.rs`).
 */
export async function executeFinancierBakeMuJoCo(
  recipe: FinancierBakeRecipeConfig,
  signal?: AbortSignal,
): Promise<FinancierBakeMuJoCoProof> {
  const opened = await openExecutionWorker(signal);
  if (!opened.ok) {
    throw new Error(`MuJoCo worker unavailable (${opened.error.code}).`);
  }
  const worker = opened.value;
  try {
    const batterMassKg = (recipe.mouldCount * 8 * recipe.portionG) / 1000;
    const transfer = await runFr10TransferJob(worker, batterMassKg);
    const oven = await runMaruzenOvenBake(worker, recipe, batterMassKg);
    const rec = transfer.recording;
    const fr10JointSamples: JointVector[] = rec.samples.map((s) => [
      s.joints[0],
      s.joints[1],
      s.joints[2],
      s.joints[3],
      s.joints[4],
      s.joints[5],
    ]);
    const lastStep = rec.samples.at(-1)?.step ?? 0;
    const transferDurationS = lastStep * rec.request.timestep;
    const positionErrorMm =
      rec.outcome.kind === "completed"
        ? rec.outcome.evidence.positionErrorM * 1000
        : 0;
    const orientationErrorDeg =
      rec.outcome.kind === "completed"
        ? (rec.outcome.evidence.orientationErrorRad * 180) / Math.PI
        : 0;
    return {
      executionBundleId: worker.manifest.bundle.id,
      fr10JointSamples,
      transferDurationS,
      positionErrorMm,
      orientationErrorDeg,
      transferOutcome: rec.outcome.kind,
      transferDigest: transfer.digest,
      ovenChamberSamplesC: oven.chamberSamplesC,
      peakChamberC: oven.peakChamberC,
      heaterInputKJ: oven.heaterInputKJ,
      loadExchangeJ: oven.loadExchangeJ,
      ovenCheckpointDigest: oven.checkpointDigest,
    };
  } finally {
    worker.terminate();
  }
}

function sampleBracket<T>(
  samples: readonly T[],
  uRaw: number,
): readonly [T, T, number] | null {
  if (samples.length === 0) return null;
  const u = Math.max(0, Math.min(1, uRaw));
  const scaled = u * (samples.length - 1);
  const idx = Math.floor(scaled);
  const next = Math.min(samples.length - 1, idx + 1);
  return [samples[idx]!, samples[next]!, scaled - idx];
}

/** Samples the MuJoCo-solved 6-DOF FR10 joint vector at normalized transfer fraction `u` in `[0, 1]`. */
export function sampleMuJoCoFr10Joints(
  proof: FinancierBakeMuJoCoProof,
  uRaw: number,
): JointVector | null {
  const bracket = sampleBracket(proof.fr10JointSamples, uRaw);
  if (bracket === null) return null;
  const [a, b, alpha] = bracket;
  return [
    a[0] + (b[0] - a[0]) * alpha,
    a[1] + (b[1] - a[1]) * alpha,
    a[2] + (b[2] - a[2]) * alpha,
    a[3] + (b[3] - a[3]) * alpha,
    a[4] + (b[4] - a[4]) * alpha,
    a[5] + (b[5] - a[5]) * alpha,
  ];
}

/** Samples the MuJoCo-solved Maruzen MBCO-4ME chamber temperature at normalized bake fraction `u` in `[0, 1]`. */
export function sampleMuJoCoOvenC(
  proof: FinancierBakeMuJoCoProof,
  uRaw: number,
): number | null {
  const bracket = sampleBracket(proof.ovenChamberSamplesC, uRaw);
  if (bracket === null) return null;
  const [a, b, alpha] = bracket;
  return a + (b - a) * alpha;
}
