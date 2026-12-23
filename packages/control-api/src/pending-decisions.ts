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

const NO_VALUE: OperationWords = { en: "None", ja: "なし" };

/**
 * The words of a fact in one language, for each card and for the speaker.
 * `from` is null when the change makes the value or keeps it.
 */
export function factTexts(
  { before, after }: Pick<PendingOperationFact, "before" | "after">,
  language: keyof OperationWords,
): Readonly<{ from: string | null; to: string }> {
  const text = (value: OperationValue): string =>
    typeof value === "string" ? value : value[language];
  const from = before === null ? null : text(before);
  const to = text(after ?? NO_VALUE);
  return { from: from === to ? null : from, to };
}

/** The facts without the text that a person wrote: what an agent may read. */
export function factsForAgent(
  facts: readonly PendingOperationFact[],
): readonly PendingOperationFact[] {
  return facts.map((fact) =>
    fact.written === true ? { ...fact, before: null, after: null } : fact,
  );
}

/** The highest level that a spoken phrase decides: each voice near a device can speak. */
export const HIGHEST_SPOKEN_LEVEL = 2;

/** An operation that waits for a person: Pantry runs it after an allow (FND-12). */
export type PendingOperation = Readonly<{
  kind: "operation";
  /** The decision id. */
  id: string;
  operation: string;
  title: OperationWords;
  facts: readonly PendingOperationFact[];
  /**
   * Who may decide it, and how: from 1 (nobody needs to) to 4 (a new sign-in).
   * A spoken phrase answers the levels 1 and 2 only.
   */
  level: 1 | 2 | 3 | 4;
  /** The digest of the exact step. The answer sends it back. */
  digest: string;
  /** Null for a step that no chat asked for. */
  caseId: string | null;
  createdAt: number;
  expiresAt: number;
}>;

/**
 * waiting -> allowed -> done | refused | unknown ; waiting -> denied | expired.
 * `allowed` is the short time in which the server runs the step.
 */
export const OPERATION_DECISION_STATES = [
  "waiting",
  "allowed",
  "done",
  "refused",
  "unknown",
  "denied",
  "expired",
] as const;
export type OperationDecisionState = (typeof OPERATION_DECISION_STATES)[number];

/** An operation of one chat, also after its answer: the card of the chat. */
export type OperationDecisionView = PendingOperation &
  Readonly<{
    state: OperationDecisionState;
    /** Whether the reader may answer it. Another reader sees who can. */
    mayDecide: boolean;
    /** Why Pantry refused the step after an allow. */
    refusal: OperationWords | null;
  }>;

/** The decisions that wait for the reader, newest first. */
export type PendingDecisionList = Readonly<{
  decisions: readonly PendingDecision[];
}>;
