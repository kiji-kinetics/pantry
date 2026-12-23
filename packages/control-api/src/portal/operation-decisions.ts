import { isNonNegativeInteger, isRecord } from "@kiji-kinetics/std";
import {
  OPERATION_DECISION_STATES,
  type OperationDecisionView,
  type OperationValue,
  type OperationWords,
  type PendingOperation,
  type PendingOperationFact,
} from "../pending-decisions.ts";

/** The cards of the operations that the agent asked for in a chat (FND-12). */
export function parseOperationDecisions(
  raw: unknown,
): readonly OperationDecisionView[] {
  // A server without these cards sends none.
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw invalid();
  return raw.map((entry: unknown) => {
    const state = isRecord(entry)
      ? OPERATION_DECISION_STATES.find((each) => each === entry.state)
      : undefined;
    if (
      !isRecord(entry) ||
      state === undefined ||
      typeof entry.mayDecide !== "boolean"
    )
      throw invalid();
    return {
      ...parsePendingOperation(entry),
      state,
      mayDecide: entry.mayDecide,
      refusal: entry.refusal === null ? null : parseWords(entry.refusal),
    };
  });
}

export function parsePendingOperation(raw: unknown): PendingOperation {
  if (!isRecord(raw)) throw invalid();
  const { level, facts, caseId } = raw;
  if (
    raw.kind !== "operation" ||
    typeof raw.id !== "string" ||
    typeof raw.operation !== "string" ||
    typeof raw.digest !== "string" ||
    !isDecisionLevel(level) ||
    !Array.isArray(facts) ||
    (caseId !== null && typeof caseId !== "string") ||
    !isNonNegativeInteger(raw.createdAt) ||
    !isNonNegativeInteger(raw.expiresAt)
  )
    throw invalid();
  return {
    kind: "operation",
    id: raw.id,
    operation: raw.operation,
    title: parseWords(raw.title),
    facts: facts.map(parseFact),
    level,
    digest: raw.digest,
    caseId,
    createdAt: raw.createdAt,
    expiresAt: raw.expiresAt,
  };
}

export function isDecisionLevel(
  raw: unknown,
): raw is PendingOperation["level"] {
  return raw === 1 || raw === 2 || raw === 3 || raw === 4;
}

function parseFact(raw: unknown): PendingOperationFact {
  if (!isRecord(raw)) throw invalid();
  return {
    label: parseWords(raw.label),
    before: parseValue(raw.before),
    after: parseValue(raw.after),
    ...(raw.written === true ? { written: true as const } : {}),
  };
}

function parseValue(raw: unknown): OperationValue | null {
  return raw === null || typeof raw === "string" ? raw : parseWords(raw);
}

export function parseWords(raw: unknown): OperationWords {
  if (
    !isRecord(raw) ||
    typeof raw.en !== "string" ||
    typeof raw.ja !== "string"
  )
    throw invalid();
  return { en: raw.en, ja: raw.ja };
}

function invalid(): Error {
  return new Error("The server returned an invalid card of a change.");
}
