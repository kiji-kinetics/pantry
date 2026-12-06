import { isRecord, parseJsonOrNull, sha256Hex } from "@kiji-kinetics/std";
import { readCellRecordingDocument, type PhysicsView } from "../index.ts";

/** A 3D rigid pose in MuJoCo order: XYZ position, then a WXYZ quaternion. */
export type Pose7 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/** Six joint angles in radians. */
export type Joints6 = readonly [number, number, number, number, number, number];

/** Parses a 6-joint angle tuple with the caller's numeric validator. */
export function parseJoints6(
  raw: unknown,
  finite: (value: unknown) => number,
  invalid: () => never,
): Joints6 {
  if (!Array.isArray(raw) || raw.length !== 6) invalid();
  return [
    finite(raw[0]),
    finite(raw[1]),
    finite(raw[2]),
    finite(raw[3]),
    finite(raw[4]),
    finite(raw[5]),
  ];
}

/** Reads every verified sample from one retained dense station recording. */
export async function readDenseStationSamples<Sample>(
  view: Exclude<PhysicsView, { kind: "unavailable" }>,
  cell: Readonly<{
    cellId: string;
    modelHash: string;
    runId: string;
    execution: Readonly<{ controllerHash: string; runtimeHash: string }>;
  }>,
  recordingKind: string,
  label: string,
  parse: (raw: unknown) => Sample,
): Promise<readonly Sample[]> {
  if (
    view.cell !== cell.cellId ||
    (await sha256Hex(view.content)) !== view.digest
  )
    throw new Error(`The ${label} recording differs from its accepted digest.`);
  let raw: unknown = parseJsonOrNull(view.content);
  if (view.kind === "cell-recorded")
    raw = parseJsonOrNull(readCellRecordingDocument(raw).native);
  if (
    !isRecord(raw) ||
    raw.kind !== recordingKind ||
    raw.modelHash !== cell.modelHash ||
    raw.runId !== cell.runId ||
    raw.runnerSha256 !== cell.execution.controllerHash ||
    raw.runtimeSha256 !== cell.execution.runtimeHash
  )
    throw new Error(`Invalid ${label} recording.`);
  const samples = isRecord(raw.motion) ? raw.motion.samples : raw.samples;
  if (!Array.isArray(samples) || samples.length === 0)
    throw new Error(`Missing ${label} samples.`);
  return samples.map(parse);
}

/** Parses a 7-number MuJoCo pose tuple with the caller's numeric validator. */
export function parsePose7(
  raw: unknown,
  finite: (value: unknown) => number,
  invalid: () => never,
): Pose7 {
  if (!Array.isArray(raw) || raw.length !== 7) invalid();
  const [x, y, z, qw, qx, qy, qz] = raw.map(finite);
  return [x!, y!, z!, qw!, qx!, qy!, qz!];
}

/** Parses a station terminal report outcome (failed or completed measurements). */
export function parseStationOutcome<Completed>(
  raw: unknown,
  onCompleted: (measurements: Record<string, unknown>) => Completed,
  invalid: () => never,
): Completed | Readonly<{ kind: "failed"; reason: string }> | null {
  if (!isRecord(raw) || !isRecord(raw.outcome)) return null;
  const value = raw.outcome;
  if (value.kind === "failed" && typeof value.reason === "string")
    return { kind: "failed", reason: value.reason };
  if (value.kind === "completed" && isRecord(value.measurements))
    return onCompleted(value.measurements);
  return invalid();
}

/** Parses a terminal report holding both outcome and measurements. */
export function parseMeasuredReport<M>(
  raw: unknown,
  parseMeasurements: (value: unknown) => M,
  invalid: () => never,
): Readonly<{
  outcome:
    | Readonly<{ kind: "completed"; measurements: M }>
    | Readonly<{ kind: "failed"; reason: string }>;
  measurements: M;
}> | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw) || !isRecord(raw.outcome)) invalid();
  const measurements = parseMeasurements(raw.measurements);
  if (raw.outcome.kind === "completed")
    return { outcome: { kind: "completed", measurements }, measurements };
  if (raw.outcome.kind === "failed" && typeof raw.outcome.reason === "string")
    return {
      outcome: { kind: "failed", reason: raw.outcome.reason },
      measurements,
    };
  return invalid();
}

/** Validates an observed reply against its cell model hash and parses its sample. */
export function readStationObservation<Sample>(
  raw: unknown,
  modelHash: string,
  label: string,
  parse: (value: unknown) => Sample,
): Sample {
  if (!isRecord(raw) || raw.kind !== "observed" || raw.modelHash !== modelHash)
    throw new Error(`The ${label} observation differs from its model.`);
  return parse(raw.sample);
}
