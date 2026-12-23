import type {
  AgentPermissionRequestSummary,
  HeldOutputSummary,
} from "./agent-permission-requests.ts";

/**
 * One decision that waits for a person, as one union over the stores that
 * hold such decisions (Refactor 17, step A2.1). Each variant names its store
 * by its kind and carries the id that the store knows. The stores stay where
 * they are; this type copies no record.
 */
export type PendingDecision =
  | PendingGovernedAction
  | PendingHeldOutput
  | PendingPermissionRequest
  | PendingEmailReview
  | PendingOperation;

/**
 * An action of the action ledger that waits for an approval: a commerce
 * action. A Case that waits for it is the same decision, so the Case
 * approval wait gives no second entry.
 */
export type PendingGovernedAction = Readonly<{
  kind: "governed_action";
  /** The nonce of the ledger entry. */
  id: string;
  host: string;
  verb: string;
  resourceKey: string;
  /** The Case that waits for this action. */
  caseId: string;
  state: "proposed" | "approval_requested";
  createdAt: number;
}>;

/** An answer or a step that an exit check stopped. */
export type PendingHeldOutput = Readonly<{
  kind: "held_output";
  /** The request id of the held output. */
  id: string;
  summary: HeldOutputSummary;
}>;

/** A permission that an agent asked for. */
export type PendingPermissionRequest = Readonly<{
  kind: "permission_request";
  /** The request id of the permission request. */
  id: string;
  summary: AgentPermissionRequestSummary;
  /** Whether the reader may allow or deny it. Another member only reads it. */
  mayDecide: boolean;
}>;

/** An email that waits for a person before the mailbox sends it. */
export type PendingEmailReview = Readonly<{
  kind: "email_review";
  /** The proposal id. */
  id: string;
  message: "gmail_reply" | "operational_new_message";
  integrationAccountId: string;
  caseId: string;
  version: number;
  createdAt: number;
}>;

/** Words for a person, in both languages of the Portal. */
export type OperationWords = Readonly<{ en: string; ja: string }>;

/** A value on a card: words, or a text that is the same in each language. */
export type OperationValue = string | OperationWords;

/** One line of a decision: a value before and after the change. */
export type PendingOperationFact = Readonly<{
  label: OperationWords;
  before: OperationValue | null;
  after: OperationValue | null;
  /**
   * The values hold text that a person wrote, such as the title of a board.
   * Only the card shows them: the agent gets the label without them (FND-07).
   */
  written?: true;
}>;

/** An operation that waits for a person: Pantry runs it after an allow (FND-12). */
export type PendingOperation = Readonly<{
  kind: "operation";
  /** The decision id. */
  id: string;
  operation: string;
  title: OperationWords;
  facts: readonly PendingOperationFact[];
  /** The digest of the exact step. The answer sends it back. */
  digest: string;
  /** Null for a step that no chat asked for. */
  caseId: string | null;
  createdAt: number;
  expiresAt: number;
}>;

/** The decisions that wait for the reader, newest first. */
export type PendingDecisionList = Readonly<{
  decisions: readonly PendingDecision[];
}>;
