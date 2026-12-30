import type {
  ActivityEffect,
  ActivityOutcome,
  ActivityReference,
  ActivityStatus,
} from "@kiji-kinetics/operations/activity";
import { isRecord } from "@kiji-kinetics/std";
import type { AnyRegisteredTool } from "./define-tool";
import { ToolRequestError } from "./errors";

type AgentActionCall = Readonly<{
  callId: string;
  tool: string;
  effect: ActivityEffect;
  executionId: string | null;
}>;

export type AgentActionRecorder = (
  call: AgentActionCall,
) => Promise<(outcome: ActivityOutcome) => Promise<void>>;

export type ToolCallSummary = Readonly<{
  tool: string;
  status: ActivityStatus;
  reference: ActivityReference | null;
}>;

const MAX_REFERENCE_ID = 600;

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

const NOT_DONE_KIND = /_not_[a-z_]+$/u;

export function actionEffect(
  tool: Pick<AnyRegisteredTool, "effect"> | undefined,
): ActivityEffect | null {
  return tool === undefined ||
    tool.effect === "read" ||
    tool.effect === "operation"
    ? null
    : tool.effect;
}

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

function operationToolOutcome(value: unknown): ActivityOutcome {
  const kind = isRecord(value) ? value.kind : null;
  if (kind === "operation_staged" && isRecord(value))
    return {
      status: "staged",
      reference: reference("decision", value.decisionId),
    };
  return {
    status: kind === "operation_done" ? "done" : "unknown",
    reference: isRecord(value) ? reference("receipt", value.activityId) : null,
  };
}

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
    } catch {}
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
