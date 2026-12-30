import type { CommandId } from "./CommandId";
import type { SessionBudgetDimension } from "./SessionBudgetDimension";
import type { SessionBudgetExhaustionId } from "./SessionBudgetExhaustionId";
import type { SessionProposalId } from "./SessionProposalId";
import type { Timestamp } from "./Timestamp";

export type CaseAssignmentTerminalDisposition =
  | { kind: "completed"; proposalId: SessionProposalId; settledAt: Timestamp }
  | { kind: "cancelled"; commandId: CommandId; settledAt: Timestamp }
  | { kind: "failed"; code: string; settledAt: Timestamp }
  | {
      kind: "budget_exhausted";
      exhaustionId: SessionBudgetExhaustionId;
      dimension: SessionBudgetDimension;
      settledAt: Timestamp;
    }
  | {
      kind: "abandoned";
      reason: CaseAssignmentAbandonReason;
      settledAt: Timestamp;
    };

type CaseAssignmentAbandonReason = "never_started" | "session_quiescent";
