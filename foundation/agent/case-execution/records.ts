import type { AgentRole } from "@kiji-kinetics/contracts";
import type {
  CaseExecutionApprovalState,
  CaseExecutionAssignmentState,
  CaseExecutionEffectState,
  CaseExecutionProposalState,
  CaseExecutionToolAuthority,
  CaseExecutionTurnMemory,
} from "@kiji-kinetics/control-api";

export type CaseExecutionCaseRecords = Readonly<{
  caseId: string;
  revision: number;
  journalThrough: number;
  connectorIds: readonly string[];
  labels: readonly string[];
  triggers: readonly CaseTriggerRecord[];
  assignments: readonly CaseAssignmentRecord[];
  sessionProposals: readonly CaseSessionProposalRecord[];
  commerceProposals: readonly CaseCommerceProposalRecord[];
  approvals: readonly CaseApprovalRecord[];
  mailProposals: readonly CaseMailProposalRecord[];
  outputs: readonly CaseOutputRecord[];
  entries: readonly CaseEntryRecord[];
  truncated: boolean;
}>;

export type CaseTriggerRecord = Readonly<{
  triggerId: string;
  source: "connector" | "cue" | "api";
  acceptedAt: number;
  title: string | null;
}>;

export type CaseAssignmentRecord = Readonly<{
  assignmentId: string;
  sessionId: string;
  role: AgentRole;
  caseRevision: number;
  state: CaseExecutionAssignmentState;
  startedAt: number | null;
  settledAt: number | null;
  failureCode: string | null;
  contextEntryIds: readonly string[];
}>;

export type CaseSessionProposalRecord = Readonly<{
  proposalId: string;
  assignmentId: string;
  sessionId: string;
  turnId: string;
  entryIds: readonly string[];
  state: Extract<
    CaseExecutionProposalState,
    "accepted" | "rebase_required" | "rejected"
  >;
  recordedAt: number | null;
}>;

export type CaseCommerceProposalRecord = Readonly<{
  proposalId: string;
  origin: Readonly<{ sessionId: string; assignmentId: string }> | null;
  turnId: string | null;
  toolCallId: string | null;
  recordedAt: number | null;
  label: number | null;
  title: string | null;
}>;

export type CaseApprovalRecord = Readonly<{
  actionNonce: string;
  proposalId: string;
  state: CaseExecutionApprovalState;
  requestedAt: number;
  decidedAt: number | null;
}>;

export type CaseMailProposalRecord = Readonly<{
  proposalId: string;
  version: number;
  state: Extract<
    CaseExecutionProposalState,
    "awaiting_approval" | "approved" | "sent" | "closed" | "unresolved"
  >;
  integrationAccountId: string | null;
  recordedAt: number | null;
}>;

export type CaseOutputRecord = Readonly<{
  outputId: string;
  deliveryId: string;
  connectorId: string;
  entryId: string;
  source:
    | Readonly<{
        kind: "agent_turn";
        proposalId: string;
        actionNonce?: never;
      }>
    | Readonly<{
        kind: "commerce_outcome";
        proposalId: string;
        actionNonce: string;
      }>
    | Readonly<{
        kind: "commerce_approval_notice";
        proposalId: string;
        actionNonce: string;
      }>
    | Readonly<{
        kind: "operator_command";
        proposalId?: never;
        actionNonce?: never;
      }>;
  state: "pending" | "delivered";
  addressedAt: number;
  receipt: Readonly<{ nativeReceiptId: string; deliveredAt: number }> | null;
  label: number | null;
}>;

export type CaseEntryRecord = Readonly<{
  entryId: string;
  sequence: number;
  label: number | null;
}>;

export type CaseExecutionSessionRecords = Readonly<{
  sessionId: string;
  assignmentId: string | null;
  labels: readonly string[];
  turns: readonly SessionTurnRecord[];
  contextTurns: readonly SessionContextTurnRecord[];
  attempts: readonly SessionAttemptRecord[];
  toolOperations: readonly SessionToolOperationRecord[];
  truncated: boolean;
}>;

export type SessionTurnRecord = Readonly<{
  turnId: string;
  assignmentId: string | null;
  state: "running" | "complete" | "failed";
  startedAt: number;
  failureCode: string | null;
  label: number | null;
  memory: CaseExecutionTurnMemory;
}>;

export type SessionContextTurnRecord = Readonly<{
  turnId: string;
  assignmentId: string;
  memory: CaseExecutionTurnMemory;
  labels: readonly number[];
}>;

export type SessionAttemptRecord = Readonly<{
  turnId: string;
  generation: number;
  state: "running" | "interrupted" | "ended";
  startedAt: number;
  interruptedAt: number | null;
}>;

export type SessionToolOperationRecord = Readonly<{
  turnId: string;
  callId: string;
  tool: string;
  state: "started" | "succeeded" | "failed";
  startedAt: number;
  settledAt: number | null;
  authority: CaseExecutionToolAuthority | null;
  receiptId: string | null;
  generation: number | null;
  settledGeneration: number | null;
}>;

export type CaseExecutionEffectRecord = Readonly<{
  actionNonce: string;
  proposalId: string;
  state: CaseExecutionEffectState;
  recordedAt: number;
  updatedAt: number;
  receipt: Readonly<{
    receiptId: string;
    status: string;
    observedAt: number;
  }> | null;
}>;

export type CaseExecutionEffectRecords = Readonly<{
  effects: readonly CaseExecutionEffectRecord[];
  truncated: boolean;
}>;

export type CaseExecutionContentTarget =
  | Readonly<{ kind: "trigger"; triggerId: string }>
  | Readonly<{ kind: "session_proposal"; proposalId: string }>
  | Readonly<{ kind: "commerce_proposal"; proposalId: string }>
  | Readonly<{ kind: "output"; outputId: string }>;

export type SessionExecutionContentTarget = Readonly<{
  kind: "tool_operation";
  turnId: string;
  callId: string;
}>;

export type CaseExecutionStoredContent = Readonly<{
  role: "input" | "arguments" | "result" | "entry" | "message" | "action";
  text: string;
}>;

export const MAX_EXECUTION_ASSIGNMENTS = 200;
export const MAX_EXECUTION_PROPOSALS = 400;
export const MAX_EXECUTION_OUTPUTS = 400;
export const MAX_EXECUTION_ENTRIES = 2_000;
export const MAX_EXECUTION_TURNS = 200;
export const MAX_EXECUTION_TOOL_OPERATIONS = 600;
export const MAX_EXECUTION_STORED_TEXT = 16_000;

export class ExecutionLabelTable {
  private readonly index = new Map<string, number>();
  readonly labels: string[] = [];

  intern(labelJson: string | null): number | null {
    if (labelJson === null || labelJson.length === 0) return null;
    const known = this.index.get(labelJson);
    if (known !== undefined) return known;
    const next = this.labels.length;
    this.labels.push(labelJson);
    this.index.set(labelJson, next);
    return next;
  }
}
