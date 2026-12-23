import { isRecord } from "@kiji-kinetics/std";
import type { AnyRegisteredTool } from "./define-tool";
import { ToolRequestError } from "./errors";

/**
 * The record of the agent's own actions (FND-09). Each tool call that is not
 * a read gets one line: the tool, a status and the id that a later read
 * needs. A line holds no argument, no result text and no name of a record,
 * because each of those is content of the turn.
 */

/**
 * - `unknown`: the call started and no outcome is recorded, or its change step
 *   failed with no words for the agent, so the change possibly happened.
 * - `done`: a receipt, an edit of a shared draft or a page command completed.
 * - `staged`: a proposal or a scheduled turn waits for a person or a time.
 * - `failed`: the tool refused in words for the agent, or it failed before its
 *   change step. Nothing changed.
 */
export const AGENT_ACTION_STATUSES = [
  "unknown",
  "done",
  "staged",
  "failed",
] as const;
export type AgentActionStatus = (typeof AGENT_ACTION_STATUSES)[number];

/** The effects of a tool that is not a read, as `ToolEffect` names them. */
export const AGENT_ACTION_EFFECTS = [
  "receipt",
  "proposal",
  "draft",
  "scheduled",
  "surface",
] as const;
export type AgentActionEffect = (typeof AGENT_ACTION_EFFECTS)[number];

/**
 * What a reference names. `commerce_action` is the nonce of the action ledger
 * of the Organisation, and `draft` is a card draft: a read joins the current
 * state of both.
 */
export const AGENT_ACTION_REFERENCE_KINDS = [
  "receipt",
  "commerce_action",
  "draft",
  "proposal",
  "job",
  "effect",
] as const;
type AgentActionReferenceKind = (typeof AGENT_ACTION_REFERENCE_KINDS)[number];

export type AgentActionReference = Readonly<{
  kind: AgentActionReferenceKind;
  id: string;
}>;

export type AgentActionOutcome = Readonly<{
  status: AgentActionStatus;
  reference: AgentActionReference | null;
}>;

/** One call that is not a read, as the executor names it to the recorder. */
export type AgentActionCall = Readonly<{
  callId: string;
  tool: string;
  effect: AgentActionEffect;
  /** The Code Mode execution of a call that a script made. */
  executionId: string | null;
}>;

/**
 * Records that a call starts, before its handler runs. It returns the
 * function that records the outcome. The host of a turn gives it; a host
 * with no record gives none.
 */
export type AgentActionRecorder = (
  call: AgentActionCall,
) => Promise<(outcome: AgentActionOutcome) => Promise<void>>;

/** One call of a turn or of a script, in the words of the record. */
export type ToolCallSummary = Readonly<{
  tool: string;
  status: AgentActionStatus;
  reference: AgentActionReference | null;
}>;

const MAX_REFERENCE_ID = 600;

/**
 * The fields of a tool value that name what a later read needs, in the order
 * of their use: the ledger nonce of a commerce proposal comes before its
 * Case proposal id, because the ledger holds the state.
 */
const REFERENCE_FIELDS: readonly (readonly [
  string,
  AgentActionReferenceKind,
])[] = [
  ["nonce", "commerce_action"],
  ["draftId", "draft"],
  ["proposalId", "proposal"],
  ["jobId", "job"],
  ["effectId", "effect"],
  ["receiptId", "receipt"],
];

/** A value whose kind says that the tool did not do what it was asked. */
const NOT_DONE_KIND = /_not_[a-z_]+$/u;

export function actionEffect(
  tool: Pick<AnyRegisteredTool, "effect"> | undefined,
): AgentActionEffect | null {
  return tool === undefined || tool.effect === "read" ? null : tool.effect;
}

/** The outcome of a call whose handler returned `value`. */
export function actionOutcomeOfValue(
  tool: Pick<
    AnyRegisteredTool,
    "effect" | "readReceipt" | "succeeded" | "outcomeUnknown"
  >,
  value: unknown,
): AgentActionOutcome {
  const reference = actionReference(tool, value);
  if (isRecord(value) && typeof value.kind === "string") {
    if (NOT_DONE_KIND.test(value.kind)) return { status: "failed", reference };
  }
  switch (tool.effect) {
    case "surface":
      if (tool.outcomeUnknown?.(value) === true)
        return { status: "unknown", reference };
      return {
        status: tool.succeeded?.(value) === true ? "done" : "failed",
        reference,
      };
    case "proposal":
    case "scheduled":
      return { status: "staged", reference };
    case "receipt":
    case "draft":
    case "read":
      return { status: "done", reference };
  }
}

/**
 * The outcome of a call that threw. A refusal in words for the agent changed
 * nothing, and so did a call that failed before its change step. Any other
 * error says nothing about the change.
 */
export function actionOutcomeOfError(
  error: unknown,
  changeStep: boolean,
): AgentActionOutcome {
  return {
    status:
      error instanceof ToolRequestError || !changeStep ? "failed" : "unknown",
    reference: null,
  };
}

function actionReference(
  tool: Pick<AnyRegisteredTool, "effect" | "readReceipt">,
  value: unknown,
): AgentActionReference | null {
  if (tool.effect === "receipt" || tool.effect === "surface") {
    try {
      return reference("receipt", tool.readReceipt(value));
    } catch {
      // The value names no receipt; a field below can still name a record.
    }
  }
  if (!isRecord(value)) return null;
  for (const [field, kind] of REFERENCE_FIELDS) {
    const found = reference(kind, value[field]);
    if (found !== null) return found;
  }
  return null;
}

function reference(
  kind: AgentActionReferenceKind,
  id: unknown,
): AgentActionReference | null {
  return typeof id === "string" &&
    id.length > 0 &&
    id.length <= MAX_REFERENCE_ID
    ? { kind, id }
    : null;
}
