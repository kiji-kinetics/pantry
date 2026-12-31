import { isRecord } from "@kiji-kinetics/std";

const DECISION_SIGNAL = "decisions_changed";

const ENCODED = JSON.stringify({ kind: DECISION_SIGNAL });

export function encodeDecisionSignal(): string {
  return ENCODED;
}

export function isDecisionSignal(raw: unknown): boolean {
  let value: unknown;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : null;
  } catch {
    return false;
  }
  return isRecord(value) && value.kind === DECISION_SIGNAL;
}

export const DECISION_SOCKET_SUFFIX = "decisions/socket";
