import {
  isNonNegativeInteger,
  isRecord,
  parseJsonOrNull,
} from "@kiji-kinetics/std";
import type { CaseExecutionEffectState } from "@kiji-kinetics/control-api";
import type {
  CaseExecutionEffectRecord,
  CaseExecutionEffectRecords,
} from "@kiji-kinetics/agent/case-execution/records";

type Row = Record<string, SqlStorageValue>;

const MAX_CASE_EFFECTS = 200;
const EFFECT_STATES: readonly CaseExecutionEffectState[] = [
  "proposed",
  "approval_requested",
  "signed",
  "executing",
  "confirmed",
  "failed",
  "rejected",
  "expired",
  "indeterminate",
];

export function readCaseEffectRecords(
  sql: SqlStorage,
  organisationId: string,
  caseId: string,
): CaseExecutionEffectRecords {
  const rows = sql
    .exec<Row>(
      `SELECT nonce, proposal_id, state, created_at, updated_at, provider_result
       FROM action_ledger
       WHERE organisation_id = ? AND case_id = ?
       ORDER BY created_at DESC, nonce DESC
       LIMIT ?`,
      organisationId,
      caseId,
      MAX_CASE_EFFECTS + 1,
    )
    .toArray();
  const truncated = rows.length > MAX_CASE_EFFECTS;
  if (truncated) rows.length = MAX_CASE_EFFECTS;
  return { truncated, effects: rows.reverse().flatMap(effectRecord) };
}

function effectRecord(row: Row): CaseExecutionEffectRecord[] {
  const state = EFFECT_STATES.find((entry) => entry === row.state);
  if (
    state === undefined ||
    typeof row.nonce !== "string" ||
    typeof row.proposal_id !== "string" ||
    !isNonNegativeInteger(row.created_at) ||
    !isNonNegativeInteger(row.updated_at)
  )
    return [];
  return [
    {
      actionNonce: row.nonce,
      proposalId: row.proposal_id,
      state,
      recordedAt: row.created_at,
      updatedAt: row.updated_at,
      receipt: storedReceipt(
        typeof row.provider_result === "string"
          ? parseJsonOrNull(row.provider_result)
          : null,
      ),
    },
  ];
}

function storedReceipt(result: unknown): CaseExecutionEffectRecord["receipt"] {
  if (
    !isRecord(result) ||
    typeof result.receiptId !== "string" ||
    typeof result.status !== "string"
  )
    return null;
  const observedAt =
    typeof result.observedAt === "string"
      ? Date.parse(result.observedAt)
      : result.observedAt;
  return isNonNegativeInteger(observedAt)
    ? { receiptId: result.receiptId, status: result.status, observedAt }
    : null;
}
