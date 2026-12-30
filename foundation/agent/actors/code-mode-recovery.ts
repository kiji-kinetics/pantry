import type { SessionRecoveryAction, TurnLifecycle } from "@kiji-kinetics/contracts";
import { parseJsonOrNull } from "@kiji-kinetics/std";
import type { StrictUnion, Variant } from "@kiji-kinetics/type-utils";
import type { CodeModeLeaseBinding } from "./code-mode-budget";
import { readCodeModeExecution } from "./code-mode-execution-record";
import {
  CodeModeResult,
  parseCodeModeReceiptPhase,
  type CodeModeReceiptPhase,
} from "./pi-durable-code-receipt";
import { parseCodeModeExecutionProjection } from "./code-mode-execution-projection";

export type RecoverableCodeModeExecution = {
  readonly executionId: string;
  readonly effectId: string;
  readonly binding: CodeModeLeaseBinding;
  readonly executionDeadlineAt: number;
};

export type CodeModeRecovery = StrictUnion<
  | { readonly kind: "no_execution" }
  | {
      readonly kind: "resumable_script";
      readonly execution: RecoverableCodeModeExecution | null;
    }
  | {
      readonly kind: "awaiting_effect_evidence";
      readonly cause: "receipt_invalid" | "execution_record_invalid";
      readonly effectId: string | null;
    }
  | {
      readonly kind: "pending_settlement";
      readonly lease: {
        readonly executionId: string;
        readonly leaseId: string;
      };
    }
  | { readonly kind: "completed" }
  | {
      readonly kind: "terminal_failure";
      readonly failure: "deadline_expired";
      readonly execution: RecoverableCodeModeExecution;
    }
>;

type ReceiptRow = Record<string, SqlStorageValue> & {
  readonly revision_kind: string;
  readonly content: string;
};

export function classifyCodeModeRecovery(
  sql: SqlStorage,
  activeTurn: TurnLifecycle,
  now: number,
): CodeModeRecovery {
  const active =
    activeTurn.kind === "awaiting_execution"
      ? {
          executionId: activeTurn.state.executionId,
          effectId: activeTurn.state.effectId,
        }
      : null;
  const receipts = readUnfinishedReceipts(sql);
  const open = receipts.filter(needsRecovery);
  const receipt = open[0];
  if (receipt === undefined) {
    if (receipts.length > 0)
      return receipts.some(isCompleted)
        ? { kind: "completed" }
        : { kind: "no_execution" };
    return active === null
      ? { kind: "no_execution" }
      : {
          kind: "awaiting_effect_evidence",
          cause: "receipt_invalid",
          effectId: active.effectId,
        };
  }
  if (receipt === null || open.length > 1)
    return {
      kind: "awaiting_effect_evidence",
      cause: "receipt_invalid",
      effectId: active?.effectId ?? null,
    };
  switch (receipt.kind) {
    case "pending_settlement":
      return { kind: "pending_settlement", lease: receipt.lease };
    case "started":
      return active === null
        ? { kind: "resumable_script", execution: null }
        : classifyAdmittedScript(sql, active, now);
    default:
      return receipt satisfies never;
  }
}

type OpenReceipt = Variant<
  CodeModeReceiptPhase,
  "started" | "pending_settlement"
>;

function needsRecovery(
  receipt: CodeModeReceiptPhase | null,
): receipt is OpenReceipt | null {
  return (
    receipt === null ||
    receipt.kind === "started" ||
    receipt.kind === "pending_settlement"
  );
}

function isCompleted(receipt: CodeModeReceiptPhase | null): boolean {
  return receipt?.kind === "completed";
}

function classifyAdmittedScript(
  sql: SqlStorage,
  active: { readonly executionId: string; readonly effectId: string },
  now: number,
): CodeModeRecovery {
  const invalid: CodeModeRecovery = {
    kind: "awaiting_effect_evidence",
    cause: "execution_record_invalid",
    effectId: active.effectId,
  };
  const stored = readCodeModeExecution(sql, active.executionId);
  if (stored.kind !== "found") return invalid;
  const authority = stored.stored.record.authority;
  if (authority.kind === "generation_unrecorded") return invalid;
  const projection = parseCodeModeExecutionProjection(
    stored.stored.stateProjection,
  );
  if (projection === null) return invalid;
  const execution: RecoverableCodeModeExecution = {
    executionId: active.executionId,
    effectId: active.effectId,
    binding: authority.binding,
    executionDeadlineAt: authority.executionDeadlineAt,
  };
  return now >= authority.executionDeadlineAt
    ? { kind: "terminal_failure", failure: "deadline_expired", execution }
    : { kind: "resumable_script", execution };
}

export function codeModeRecoveryRebind(
  recovery: CodeModeRecovery,
): RecoverableCodeModeExecution | null {
  switch (recovery.kind) {
    case "resumable_script":
    case "terminal_failure":
      return recovery.execution;
    case "no_execution":
    case "awaiting_effect_evidence":
    case "pending_settlement":
    case "completed":
      return null;
    default:
      return recovery satisfies never;
  }
}

export function codeModeRecoveryAction(
  recovery: CodeModeRecovery,
): SessionRecoveryAction {
  switch (recovery.kind) {
    case "no_execution":
    case "resumable_script":
    case "pending_settlement":
    case "completed":
    case "terminal_failure":
      return { kind: "resume_task" };
    case "awaiting_effect_evidence":
      return recovery.effectId === null
        ? { kind: "blocked", reason: "implementation" }
        : {
            kind: "await_evidence",
            evidence: { kind: "effect_receipt", effectId: recovery.effectId },
          };
    default:
      return recovery satisfies never;
  }
}

function readUnfinishedReceipts(
  sql: SqlStorage,
): (CodeModeReceiptPhase | null)[] {
  return sql
    .exec<ReceiptRow>(
      `SELECT r.kind AS revision_kind, r.content
       FROM documents d JOIN tasks t ON t.id = d.owner_id
       JOIN document_revisions r ON r.document_id = d.id
       WHERE d.kind = ? AND d.scope_kind = 'task' AND t.status <> 'terminal'
         AND d.retired_at IS NULL
         AND r.seq = (SELECT MAX(seq) FROM document_revisions WHERE document_id = d.id)`,
      CodeModeResult.definition.kind,
    )
    .toArray()
    .map(receiptPhase);
}

function receiptPhase(row: ReceiptRow): CodeModeReceiptPhase | null {
  return row.revision_kind === "base"
    ? parseCodeModeReceiptPhase(parseJsonOrNull(row.content))
    : null;
}
