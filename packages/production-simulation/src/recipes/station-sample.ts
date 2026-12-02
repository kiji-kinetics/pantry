import { isRecord } from "@kiji-kinetics/std";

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
