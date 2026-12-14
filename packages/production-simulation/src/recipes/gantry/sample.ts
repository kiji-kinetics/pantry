import { isRecord, parseJsonOrNull, sha256Hex } from "@kiji-kinetics/std";
import { readCellRecordingDocument, type PhysicsView } from "../../index.ts";
import type { PersistentGantryCell } from "@kiji-kinetics/bakery-model/bakery-physics";
import {
  parsePose7,
  parseStationOutcome,
  type Pose7,
} from "../station-sample.ts";

/** A pose in MuJoCo order: position, then a WXYZ quaternion. */
type GantryPose = Pose7;

export type GantryStationReceipt = Readonly<{
  station: string;
  trayIndex: number;
  posErrMm: number;
  maxTiltDeg: number;
  speedMS: number;
  ovenRail2TouchN: number;
  rackSlot7Contacts: number;
  gripperReleased: boolean;
  passed: boolean;
}>;

type GantryOutcome =
  | Readonly<{
      kind: "completed";
      elapsedS: number;
      maxTrayTiltDeg: number;
      unexpectedArmContacts: number;
      ovenReceipt: GantryStationReceipt | null;
      rackReceipt: GantryStationReceipt | null;
      ovenReceipts: readonly GantryStationReceipt[];
      rackReceipts: readonly GantryStationReceipt[];
      reason?: never;
    }>
  | Readonly<{ kind: "failed"; reason: string }>;

/** One accepted 2 ms solver step of the 1–4 tray ceiling gantry cell. */
export type GantrySample = Readonly<{
  step: number;
  railX: number;
  joints: readonly [number, number, number, number, number, number];
  clampM: number;
  doorRad: number;
  fanRad: number;
  damperRad: number;
  tray: GantryPose;
  trays: readonly [GantryPose, GantryPose, GantryPose, GantryPose];
  trayCount: number;
  activeTrayIndex: number;
  trayTiltDeg: number;
  traySpeedMS: number;
  ovenRail2TouchN: number;
  ovenRailTouchN: readonly [number, number, number, number];
  rackSlot7Contacts: number;
  rackSlotContacts: readonly [number, number, number, number];
  unexpectedArmContacts: number;
  wristForceN?: readonly [number, number, number];
  wristTorqueNm?: readonly [number, number, number];
  peakTorqueRatio?: number;
  control: Readonly<{
    phase: string;
    task: string;
    elapsedS: number | null;
  }>;
  outcome: GantryOutcome | null;
}>;

const PARKED_POSE: GantryPose = [0, 20, 0.0005, 1, 0, 0, 0];

function invalid(): never {
  throw new Error("Invalid ceiling gantry sample.");
}
function finite(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : invalid();
}
function nullableFinite(raw: unknown): number | null {
  return raw === null ? null : finite(raw);
}
function pose(raw: unknown): GantryPose {
  return parsePose7(raw, finite, invalid);
}
function receipt(raw: unknown): GantryStationReceipt | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw) || typeof raw.station !== "string") invalid();
  if (
    typeof raw.gripperReleased !== "boolean" ||
    typeof raw.passed !== "boolean"
  )
    invalid();
  return {
    station: raw.station,
    trayIndex: raw.trayIndex === undefined ? 0 : finite(raw.trayIndex),
    posErrMm: finite(raw.posErrMm),
    maxTiltDeg: finite(raw.maxTiltDeg),
    speedMS: finite(raw.speedMS),
    ovenRail2TouchN: finite(raw.ovenRail2TouchN),
    rackSlot7Contacts: finite(raw.rackSlot7Contacts),
    gripperReleased: raw.gripperReleased,
    passed: raw.passed,
  };
}
function receiptList(
  raw: unknown,
  fallback: GantryStationReceipt | null,
): readonly GantryStationReceipt[] {
  if (Array.isArray(raw)) {
    const out: GantryStationReceipt[] = [];
    for (const item of raw) {
      const parsed = receipt(item);
      if (parsed === null) invalid();
      out.push(parsed);
    }
    if (out.length > 0) return out;
  }
  return fallback === null ? [] : [fallback];
}
function outcome(raw: unknown): GantryOutcome | null {
  return parseStationOutcome(
    raw,
    (m) => {
      const ovenReceipt = receipt(m.ovenReceipt);
      const rackReceipt = receipt(m.rackReceipt);
      return {
        kind: "completed" as const,
        elapsedS: finite(m.elapsedS),
        maxTrayTiltDeg: finite(m.maxTrayTiltDeg),
        unexpectedArmContacts: finite(m.unexpectedArmContacts),
        ovenReceipt,
        rackReceipt,
        ovenReceipts: receiptList(m.ovenReceipts, ovenReceipt),
        rackReceipts: receiptList(m.rackReceipts, rackReceipt),
      };
    },
    invalid,
  );
}

function quadNumbers(
  raw: unknown,
  fallback: readonly [number, number, number, number],
): readonly [number, number, number, number] {
  if (raw === undefined) return fallback;
  if (!Array.isArray(raw) || raw.length !== 4) invalid();
  return [finite(raw[0]), finite(raw[1]), finite(raw[2]), finite(raw[3])];
}

function quadPoses(
  raw: unknown,
  primary: GantryPose,
): readonly [GantryPose, GantryPose, GantryPose, GantryPose] {
  if (raw === undefined)
    return [primary, PARKED_POSE, PARKED_POSE, PARKED_POSE];
  if (!Array.isArray(raw) || raw.length !== 4) invalid();
  return [pose(raw[0]), pose(raw[1]), pose(raw[2]), pose(raw[3])];
}

function optionalVec3(
  raw: unknown,
): readonly [number, number, number] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!Array.isArray(raw) || raw.length !== 3) invalid();
  return [finite(raw[0]), finite(raw[1]), finite(raw[2])];
}

function parseGantrySample(raw: unknown): GantrySample {
  if (!isRecord(raw)) invalid();
  const control = raw.control;
  if (
    !isRecord(control) ||
    typeof control.phase !== "string" ||
    typeof control.task !== "string" ||
    !Array.isArray(raw.joints) ||
    raw.joints.length !== 6
  )
    invalid();
  const primaryTray = pose(raw.tray);
  const ovenRail2TouchN = finite(raw.ovenRail2TouchN);
  const rackSlot7Contacts = finite(raw.rackSlot7Contacts);
  return {
    step: finite(raw.step),
    railX: finite(raw.railX),
    joints: [
      finite(raw.joints[0]),
      finite(raw.joints[1]),
      finite(raw.joints[2]),
      finite(raw.joints[3]),
      finite(raw.joints[4]),
      finite(raw.joints[5]),
    ],
    clampM: finite(raw.clampM),
    doorRad: finite(raw.doorRad),
    fanRad: finite(raw.fanRad),
    damperRad: finite(raw.damperRad),
    tray: primaryTray,
    trays: quadPoses(raw.trays, primaryTray),
    trayCount: raw.trayCount === undefined ? 1 : finite(raw.trayCount),
    activeTrayIndex:
      raw.activeTrayIndex === undefined ? 0 : finite(raw.activeTrayIndex),
    trayTiltDeg: finite(raw.trayTiltDeg),
    traySpeedMS: finite(raw.traySpeedMS),
    ovenRail2TouchN,
    ovenRailTouchN: quadNumbers(raw.ovenRailTouchN, [0, ovenRail2TouchN, 0, 0]),
    rackSlot7Contacts,
    rackSlotContacts: quadNumbers(raw.rackSlotContacts, [
      0,
      0,
      rackSlot7Contacts,
      0,
    ]),
    unexpectedArmContacts: finite(raw.unexpectedArmContacts),
    ...(optionalVec3(raw.wristForceN) !== undefined
      ? { wristForceN: optionalVec3(raw.wristForceN) }
      : {}),
    ...(optionalVec3(raw.wristTorqueNm) !== undefined
      ? { wristTorqueNm: optionalVec3(raw.wristTorqueNm) }
      : {}),
    ...(raw.peakTorqueRatio !== undefined && raw.peakTorqueRatio !== null
      ? { peakTorqueRatio: finite(raw.peakTorqueRatio) }
      : {}),
    control: {
      phase: control.phase,
      task: control.task,
      elapsedS: nullableFinite(control.elapsedS),
    },
    outcome: outcome(raw.report),
  };
}

/** The gantry cell's current state from the worker, before any recording. */
export function readGantryObservation(
  raw: unknown,
  cell: PersistentGantryCell,
): GantrySample {
  if (
    !isRecord(raw) ||
    raw.kind !== "observed" ||
    raw.modelHash !== cell.modelHash
  )
    throw new Error("The ceiling gantry observation differs from its model.");
  return parseGantrySample(raw.sample);
}

/** Every accepted sample of a ceiling gantry recording the engine retained. */
export async function readGantrySamples(
  view: Exclude<PhysicsView, { kind: "unavailable" }>,
  cell: PersistentGantryCell,
): Promise<readonly GantrySample[]> {
  if (
    view.cell !== cell.cellId ||
    (await sha256Hex(view.content)) !== view.digest
  )
    throw new Error(
      "The ceiling gantry recording differs from its accepted digest.",
    );
  let raw: unknown = parseJsonOrNull(view.content);
  if (view.kind === "cell-recorded")
    raw = parseJsonOrNull(readCellRecordingDocument(raw).native);
  if (
    !isRecord(raw) ||
    raw.kind !== "gantry-physics-recording" ||
    raw.modelHash !== cell.modelHash ||
    raw.runId !== cell.runId ||
    raw.runnerSha256 !== cell.execution.controllerHash ||
    raw.runtimeSha256 !== cell.execution.runtimeHash
  )
    throw new Error("Invalid ceiling gantry recording.");
  const samples = isRecord(raw.motion) ? raw.motion.samples : raw.samples;
  if (!Array.isArray(samples) || samples.length === 0)
    throw new Error("Missing ceiling gantry samples.");
  return samples.map(parseGantrySample);
}
