import { canonicalJson, sha256HexSync } from "@kiji-kinetics/std";
import type {
  CobotClock,
  CobotReport,
  CobotTask,
  CobotTaskMessage,
} from "@kiji-kinetics/control-api/device-cobot";

export type {
  CarrierAt,
  CobotClockEntry,
  CobotObserved,
  CobotPlace,
  CobotReport,
  CobotStation,
  CobotTask,
  CobotTaskMessage,
  DeviceRunState,
} from "@kiji-kinetics/control-api/device-cobot";

export type PhysicalEvidence = CobotTaskMessage | CobotReport | CobotClock;

export type ClockOrigin = Readonly<Record<string, number>>;

export const SOURCE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;

export function dispatchIdentity(
  runId: string,
  executionId: string,
  attemptId: string,
): string {
  const digest = sha256HexSync(
    canonicalJson({ runId, executionId, attemptId }),
  );
  return `dsp_${digest.slice(0, 24)}`;
}

export function sameTask(left: CobotTask, right: CobotTask): boolean {
  return canonicalJson(left) === canonicalJson(right);
}
