import { isRecord } from "@kiji-kinetics/std";
import type { PersistentLooseTinCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import type { PhysicsView } from "../../index.ts";
import {
  parseJoints6,
  parseMeasuredReport,
  parsePose7,
  readDenseStationSamples,
  readStationObservation,
  type Joints6,
  type Pose7,
} from "../station-sample.ts";

type LooseTinMeasurements = Readonly<{
  robot: "fairino-fr10" | "universal-robots-ur5e" | "fanuc-crx10ial";
  regime: "financier" | "tall-mould";
  tinFriction: number;
  speedScale: number;
  trayPlacedErrMm: number;
  maxTrayAccelMps2: number;
  maxTrayTiltDeg: number;
  maxTinSlipMm: number;
  finalMaxSlipMm: number;
  maxTinTiltDeg: number;
  rimImpactSteps: number;
  tippedCount: number;
  ejectedCount: number;
  safeCarry: boolean;
}>;

type LooseTinReport = Readonly<{
  outcome:
    | Readonly<{ kind: "completed"; measurements: LooseTinMeasurements }>
    | Readonly<{ kind: "failed"; reason: string }>;
  measurements: LooseTinMeasurements;
}>;

export type LooseTinSample = Readonly<{
  step: number;
  joints: Joints6;
  clampM: number;
  tool: Pose7;
  jaw: Pose7;
  tray: Pose7;
  tins: readonly [Pose7, Pose7, Pose7, Pose7, Pose7, Pose7, Pose7, Pose7];
  maxTinSlipMm: number;
  finalMaxSlipMm: number;
  maxTinTiltDeg: number;
  maxTrayTiltDeg: number;
  maxTrayAccelMps2: number;
  rimImpactSteps: number;
  tippedCount: number;
  ejectedCount: number;
  trayPlacedErrMm: number;
  safeCarry: boolean;
  control: Readonly<{
    phase: string;
    elapsedS: number | null;
  }>;
  report: LooseTinReport | null;
}>;

function invalid(): never {
  throw new Error("Invalid loose-tin sample.");
}
function finite(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : invalid();
}
function nullableFinite(raw: unknown): number | null {
  return raw === null ? null : finite(raw);
}
function parseTinMetrics(raw: Record<string, unknown>) {
  if (typeof raw.safeCarry !== "boolean") invalid();
  return {
    trayPlacedErrMm: finite(raw.trayPlacedErrMm),
    maxTrayAccelMps2: finite(raw.maxTrayAccelMps2),
    maxTrayTiltDeg: finite(raw.maxTrayTiltDeg),
    maxTinSlipMm: finite(raw.maxTinSlipMm),
    finalMaxSlipMm: finite(raw.finalMaxSlipMm),
    maxTinTiltDeg: finite(raw.maxTinTiltDeg),
    rimImpactSteps: finite(raw.rimImpactSteps),
    tippedCount: finite(raw.tippedCount),
    ejectedCount: finite(raw.ejectedCount),
    safeCarry: raw.safeCarry,
  };
}
function parseMeasurements(raw: unknown): LooseTinMeasurements {
  if (!isRecord(raw)) invalid();
  const { robot, regime } = raw;
  if (
    (robot !== "fairino-fr10" &&
      robot !== "universal-robots-ur5e" &&
      robot !== "fanuc-crx10ial") ||
    (regime !== "financier" && regime !== "tall-mould")
  )
    invalid();
  return {
    robot,
    regime,
    tinFriction: finite(raw.tinFriction),
    speedScale: finite(raw.speedScale),
    ...parseTinMetrics(raw),
  };
}

function parseLooseTinSample(raw: unknown): LooseTinSample {
  if (!isRecord(raw) || !isRecord(raw.control)) invalid();
  if (
    typeof raw.control.phase !== "string" ||
    !Array.isArray(raw.tins) ||
    raw.tins.length !== 8
  )
    invalid();
  const tins = raw.tins.map((pose) =>
    parsePose7(pose, finite, invalid),
  ) as unknown as LooseTinSample["tins"];
  return {
    step: finite(raw.step),
    joints: parseJoints6(raw.joints, finite, invalid),
    clampM: finite(raw.clampM),
    tool: parsePose7(raw.tool, finite, invalid),
    jaw: parsePose7(raw.jaw, finite, invalid),
    tray: parsePose7(raw.tray, finite, invalid),
    tins,
    ...parseTinMetrics(raw),
    control: {
      phase: raw.control.phase,
      elapsedS: nullableFinite(raw.control.elapsedS),
    },
    report: parseMeasuredReport(raw.report, parseMeasurements, invalid),
  };
}

export function readLooseTinObservation(
  raw: unknown,
  cell: PersistentLooseTinCell,
): LooseTinSample {
  return readStationObservation(raw, cell.modelHash, "loose-tin", parseLooseTinSample);
}

export function readLooseTinSamples(
  view: Exclude<PhysicsView, { kind: "unavailable" }>,
  cell: PersistentLooseTinCell,
): Promise<readonly LooseTinSample[]> {
  return readDenseStationSamples(
    view,
    cell,
    "loose-tin-physics-recording",
    "loose-tin",
    parseLooseTinSample,
  );
}
