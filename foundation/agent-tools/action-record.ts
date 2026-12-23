import type {
  ActivityEffect,
  ActivityOutcome,
  ActivityReference,
  ActivityStatus,
} from "@kiji-kinetics/operations/activity";
import { isRecord } from "@kiji-kinetics/std";
import type { AnyRegisteredTool } from "./define-tool";
import { ToolRequestError } from "./errors";

/**
 * The record of the agent's own actions (FND-09). Each tool call that is not
 * a read gets one line: the tool, a status and the id that a later read
 * needs. A line holds no argument, no result text and no name of a record,
 * because each of those is content of the turn.
 */

/** One call that is not a read, as the executor names it to the recorder. */
export type AgentActionCall = Readonly<{
  callId: string;
  tool: string;
  effect: ActivityEffect;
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
) => Promise<(outcome: ActivityOutcome) => Promise<void>>;

/** One call of a turn or of a script, in the words of the record. */
export type ToolCallSummary = Readonly<{
  tool: string;
  status: ActivityStatus;
  reference: ActivityReference | null;
}>;

const MAX_REFERENCE_ID = 600;

/**
 * The fields of a tool value that name what a later read needs, in the order
 * of their use: the ledger nonce of a commerce proposal comes before its
 * Case proposal id, because the ledger holds the state.
 */
const REFERENCE_FIELDS: readonly (readonly [
  string,
  ActivityReference["kind"],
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
): ActivityEffect | null {
  // The gate of an operation writes its own line (FND-12).
  return tool === undefined ||
    tool.effect === "read" ||
    tool.effect === "operation"
    ? null
    : tool.effect;
}

/** The outcome of a call whose handler returned `value`. */
export function actionOutcomeOfValue(
  tool: Pick<
    AnyRegisteredTool,
    "effect" | "readReceipt" | "succeeded" | "outcomeUnknown"
  >,
  value: unknown,
): ActivityOutcome {
  const reference = actionReference(tool, value);
  if (isRecord(value) && typeof value.kind === "string") {
    if (NOT_DONE_KIND.test(value.kind)) return { status: "failed", reference };
  }
  switch (tool.effect) {
    case "operation":
      return operationToolOutcome(value);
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

/** The value of an operation's tool names its end and its decision. */
function operationToolOutcome(value: unknown): ActivityOutcome {
  const kind = isRecord(value) ? value.kind : null;
  if (kind === "operation_staged" && isRecord(value))
    return {
      status: "staged",
      reference: reference("decision", value.decisionId),
    };
  return {
    status: kind === "operation_done" ? "done" : "unknown",
    // `activity_read` finds the line by this id.
    reference: isRecord(value) ? reference("receipt", value.activityId) : null,
  };
}

/**
 * The outcome of a call that threw. A refusal in words for the agent changed
 * nothing, and so did a call that failed before its change step. Any other
 * error says nothing about the change.
 */
export function actionOutcomeOfError(
  error: unknown,
  changeStep: boolean,
): ActivityOutcome {
  return {
    status:
      error instanceof ToolRequestError || !changeStep ? "failed" : "unknown",
    reference: null,
  };
}

function actionReference(
  tool: Pick<AnyRegisteredTool, "effect" | "readReceipt">,
  value: unknown,
): ActivityReference | null {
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
  kind: ActivityReference["kind"],
  id: unknown,
): ActivityReference | null {
  return typeof id === "string" &&
    id.length > 0 &&
    id.length <= MAX_REFERENCE_ID
    ? { kind, id }
    : null;
}
