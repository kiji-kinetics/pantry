import { isRecord } from "@kiji-kinetics/std";
import type { PersistentTwoArmCell } from "@kiji-kinetics/bakery-model/bakery-physics";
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

type TwoArmTrayReceipt = Readonly<{
  posErrMm: number;
  tiltDeg: number;
  finalXyz: readonly [number, number, number];
}>;

type TwoArmMeasurements = Readonly<{
  mode: "overlapped" | "sequential" | "conflict";
  cycleSeconds: number;
  c1InterlockWaitS: number;
  c2ClearedMouthS: number | null;
  minArmToArmMm: number;
  minCobot1ToDoorMm: number;
  minCobot2ToDoorMm: number;
  minTrayToTrayMm: number;
  armToArmContacts: number;
  trayToTrayContacts: number;
  doorContacts: number;
  maxInterArmContactN: number;
  trayBakedAtRack: TwoArmTrayReceipt;
  trayFreshAtRail2: TwoArmTrayReceipt;
}>;

type TwoArmReport = Readonly<{
  outcome:
    | Readonly<{ kind: "completed"; measurements: TwoArmMeasurements }>
    | Readonly<{ kind: "failed"; reason: string }>;
  measurements: TwoArmMeasurements;
}>;

export type TwoArmSample = Readonly<{
  step: number;
  cobot1Joints: Joints6;
  cobot2Joints: Joints6;
  cobot1ClampM: number;
  cobot2ClampM: number;
  cobot1Tool: Pose7;
  cobot1Jaw: Pose7;
  cobot2Tool: Pose7;
  cobot2Jaw: Pose7;
  trayFresh: Pose7;
  trayBaked: Pose7;
  mouthFree: boolean;
  c1InterlockWaitS: number;
  c2ClearedMouthS: number | null;
  minArmToArmMm: number;
  minCobot1ToDoorMm: number;
  minCobot2ToDoorMm: number;
  minTrayToTrayMm: number;
  armToArmContacts: number;
  trayToTrayContacts: number;
  doorContacts: number;
  maxInterArmContactN: number;
  control: Readonly<{
    cobot1Phase: string;
    cobot2Phase: string;
    elapsedS: number | null;
  }>;
  report: TwoArmReport | null;
}>;

function invalid(): never {
  throw new Error("Invalid two-arm sample.");
}
function finite(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : invalid();
}
function nullableFinite(raw: unknown): number | null {
  return raw === null ? null : finite(raw);
}
function parseReceipt(raw: unknown): TwoArmTrayReceipt {
  if (!isRecord(raw) || !Array.isArray(raw.finalXyz) || raw.finalXyz.length !== 3)
    invalid();
  return {
    posErrMm: finite(raw.posErrMm),
    tiltDeg: finite(raw.tiltDeg),
    finalXyz: [
      finite(raw.finalXyz[0]),
      finite(raw.finalXyz[1]),
      finite(raw.finalXyz[2]),
    ],
  };
}
function parseClearanceMetrics(raw: Record<string, unknown>) {
  return {
    c1InterlockWaitS: finite(raw.c1InterlockWaitS),
    c2ClearedMouthS: nullableFinite(raw.c2ClearedMouthS),
    minArmToArmMm: finite(raw.minArmToArmMm),
    minCobot1ToDoorMm: finite(raw.minCobot1ToDoorMm),
    minCobot2ToDoorMm: finite(raw.minCobot2ToDoorMm),
    minTrayToTrayMm: finite(raw.minTrayToTrayMm),
    armToArmContacts: finite(raw.armToArmContacts),
    trayToTrayContacts: finite(raw.trayToTrayContacts),
    doorContacts: finite(raw.doorContacts),
    maxInterArmContactN: finite(raw.maxInterArmContactN),
  };
}
function parseMeasurements(raw: unknown): TwoArmMeasurements {
  if (!isRecord(raw)) invalid();
  const mode = raw.mode;
  if (mode !== "overlapped" && mode !== "sequential" && mode !== "conflict")
    invalid();
  return {
    mode,
    cycleSeconds: finite(raw.cycleSeconds),
    ...parseClearanceMetrics(raw),
    trayBakedAtRack: parseReceipt(raw.trayBakedAtRack),
    trayFreshAtRail2: parseReceipt(raw.trayFreshAtRail2),
  };
}

function parseTwoArmSample(raw: unknown): TwoArmSample {
  if (!isRecord(raw) || !isRecord(raw.control)) invalid();
  if (
    typeof raw.control.cobot1Phase !== "string" ||
    typeof raw.control.cobot2Phase !== "string" ||
    typeof raw.mouthFree !== "boolean"
  )
    invalid();
  return {
    step: finite(raw.step),
    cobot1Joints: parseJoints6(raw.cobot1Joints, finite, invalid),
    cobot2Joints: parseJoints6(raw.cobot2Joints, finite, invalid),
    cobot1ClampM: finite(raw.cobot1ClampM),
    cobot2ClampM: finite(raw.cobot2ClampM),
    cobot1Tool: parsePose7(raw.cobot1Tool, finite, invalid),
    cobot1Jaw: parsePose7(raw.cobot1Jaw, finite, invalid),
    cobot2Tool: parsePose7(raw.cobot2Tool, finite, invalid),
    cobot2Jaw: parsePose7(raw.cobot2Jaw, finite, invalid),
    trayFresh: parsePose7(raw.trayFresh, finite, invalid),
    trayBaked: parsePose7(raw.trayBaked, finite, invalid),
    mouthFree: raw.mouthFree,
    ...parseClearanceMetrics(raw),
    control: {
      cobot1Phase: raw.control.cobot1Phase,
      cobot2Phase: raw.control.cobot2Phase,
      elapsedS: nullableFinite(raw.control.elapsedS),
    },
    report: parseMeasuredReport(raw.report, parseMeasurements, invalid),
  };
}

export function readTwoArmObservation(
  raw: unknown,
  cell: PersistentTwoArmCell,
): TwoArmSample {
  return readStationObservation(raw, cell.modelHash, "two-arm", parseTwoArmSample);
}

export function readTwoArmSamples(
  view: Exclude<PhysicsView, { kind: "unavailable" }>,
  cell: PersistentTwoArmCell,
): Promise<readonly TwoArmSample[]> {
  return readDenseStationSamples(
    view,
    cell,
    "two-arm-physics-recording",
    "two-arm",
    parseTwoArmSample,
  );
}
