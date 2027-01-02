import type {
  AuthorizedHarnessToolResult,
  HarnessToolOutput,
} from "@kiji-kinetics/contracts";
import { errorMessage, sha256Hex } from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import type { AnyRegisteredTool, ToolResultEnvelope } from "../define-tool";
import {
  actionEffect,
  actionOutcomeOfError,
  actionOutcomeOfValue,
  type AgentActionRecorder,
  type ToolCallSummary,
} from "../action-record";
import type { ActivityOutcome } from "@kiji-kinetics/operations/activity";
import { ToolRequestError } from "../errors";
import { PictureToolResult, PicturedValue } from "../picture-result";
import {
  type HarnessPermissionRequestTool,
  PERMISSION_REQUEST_TOOL_NAME,
  parsePermissionRequestArgs,
  requestDeniedRead,
} from "./permission";
import { isSelectedCatalogToolName } from "./selection";
import { type EffectSettle, settleWithoutSession } from "../tool-effect";
import {
  toolHandler,
  toolPrepare,
  type ToolRegistry,
  type ToolServiceSet,
} from "./tool-registry";
import type {
  HarnessCapabilityClaim,
  HarnessCapabilityName,
  HarnessCodeModeExecutionLease,
  HarnessToolDefinition,
} from "./types";

const MAX_FAILURE_BYTES = 24 * 1024;

const ENCODER = new TextEncoder();

const CAPABILITY_FAILURE_TEXT =
  "The capability could not complete this request. Authoritative data is unavailable; retry once without inferring a broader outage.";

const UNCONFIRMED_CHANGE_TEXT =
  "This step did not complete, and Kiji Pantry cannot confirm if the change happened. Do not call this tool again yet. First read the record that the step changes, and call the tool again only if the change is not there. If you cannot read the record, tell the person that the outcome is not known.";

type CallProgress = { changeStep: boolean };

class CapabilityBudgetError extends ToolRequestError {}

const SPENT_BUDGET_CODES: ReadonlySet<string> = new Set([
  "budget_exhausted",
  "budget_tool_calls_spent",
]);

const CAPABILITY_BUDGET_TEXT =
  "This conversation used its budget of tool calls, so this call did not run. Do not retry it or guess its result. Tell the person that the conversation reached its tool-call budget, and that an owner or admin can raise the budget under Access in the Portal.";

export type CatalogExecutionContext =
  | { readonly kind: "direct"; readonly executionLease?: never }
  | {
      readonly kind: "code_mode";
      readonly executionLease: HarnessCodeModeExecutionLease;
    };

type ToolHostProfile = Readonly<{
  envelope: ToolResultEnvelope;
  outsideCatalog: (name: string) => string;
}>;

export type CatalogToolAuthority = {
  readonly registry: ToolRegistry;
  readonly definitions: readonly HarnessToolDefinition[];
  readonly services: ToolServiceSet;
  readonly requestPermission?: HarnessPermissionRequestTool;
  readonly claimCapability: HarnessCapabilityClaim;
  readonly settleEffect?: EffectSettle;
  readonly recordAction?: AgentActionRecorder;
  readonly observeCall?: (callId: string, call: ToolCallSummary) => void;
  readonly profile?: ToolHostProfile;
};

export function executeNativeCatalogTool(
  authority: CatalogToolAuthority,
  executionLease: HarnessCodeModeExecutionLease,
  name: string,
  inputJson: string,
  callId: string,
): Promise<AuthorizedHarnessToolResult> {
  return executeCatalogTool(
    authority,
    { kind: "code_mode", executionLease },
    name,
    inputJson,
    callId,
  );
}

export async function executeCatalogTool(
  authority: CatalogToolAuthority,
  execution: CatalogExecutionContext,
  name: string,
  inputJson: string,
  callId: string,
): Promise<AuthorizedHarnessToolResult> {
  const tool = authority.registry.find(name);
  const { profile } = authority;
  const envelope = profile?.envelope ?? tool?.result;
  const failed = (detail: string): Promise<AuthorizedHarnessToolResult> =>
    envelope === undefined
      ? authorizedRead(failedToolOutput(detail), "failed")
      : envelope.failure(detail);
  if (
    (profile === undefined && callId.length === 0) ||
    !isSelectedCatalogToolName(authority.definitions, name)
  ) {
    return failed(
      profile?.outsideCatalog(name) ??
        "Tool request exceeded its accepted boundary",
    );
  }
  let input: unknown = inputJson;
  if (profile === undefined) {
    try {
      input = JSON.parse(inputJson);
    } catch {
      return failed("Tool input was not valid JSON");
    }
  }

  let codeModeValue: unknown;
  const progress: CallProgress = { changeStep: false };
  try {
    codeModeValue = await executeSelectedTool(
      authority,
      tool,
      execution,
      name,
      input,
      callId,
      progress,
    );
    if (envelope !== undefined) {
      return await envelope.success(codeModeValue);
    }
  } catch (error) {
    if (profile !== undefined) {
      if (!(error instanceof ToolRequestError)) throw error;
      return failed(error.message);
    }
    logCapabilityFailure(name, callId, error);
    let failure =
      progress.changeStep && tool !== undefined && tool.effect !== "read"
        ? UNCONFIRMED_CHANGE_TEXT
        : CAPABILITY_FAILURE_TEXT;
    if (error instanceof ToolRequestError) {
      failure = error.message;
    } else {
      failure = tool?.unconfirmedFailure ?? failure;
    }
    if (error instanceof ToolRequestError && error.requestableRead !== null) {
      failure = await requestDeniedRead(
        authority.requestPermission,
        execution,
        error.requestableRead,
        failure,
      );
    }
    return failed(failure);
  }
  if (codeModeValue instanceof PicturedValue) {
    return new PictureToolResult(
      await authorizedRead(succeededToolOutput(codeModeValue.value)),
      codeModeValue.pictures,
    );
  }
  const output = succeededToolOutput(codeModeValue);
  if (tool?.effect === "surface") {
    return authorizedSurfaceEffect(
      output,
      tool.readReceipt(codeModeValue),
      tool.succeeded?.(codeModeValue) === true ? "succeeded" : "failed",
    );
  }
  if (
    tool?.effect === "receipt" ||
    (tool?.effect === "operation" &&
      actionOutcomeOfValue(tool, codeModeValue).status === "done")
  ) {
    return authorizedProviderEffect(output, tool.readReceipt(codeModeValue));
  }
  return authorizedRead(output);
}

async function executeSelectedTool(
  authority: CatalogToolAuthority,
  tool: AnyRegisteredTool | undefined,
  execution: CatalogExecutionContext,
  name: string,
  input: unknown,
  callId: string,
  progress: CallProgress,
): Promise<unknown> {
  if (tool === undefined) {
    if (name !== PERMISSION_REQUEST_TOOL_NAME) {
      throw new Error("Tool request exceeded its accepted boundary");
    }
    if (execution.kind !== "direct") {
      throw new TypeError("request_permission requires a direct call");
    }
    if (authority.requestPermission === undefined) {
      throw new Error("Permission requests are unavailable");
    }
    return authority.requestPermission(parsePermissionRequestArgs(input));
  }
  if (tool.directOnly && execution.kind !== "direct") {
    throw new TypeError(`${tool.name} requires a direct call`);
  }
  const prepare = toolPrepare(tool, authority.services);
  const handler =
    tool.prepare === undefined
      ? toolHandler(tool, authority.services)
      : undefined;
  if (prepare === undefined && handler === undefined) {
    throw new Error(tool.unavailable);
  }
  const request = tool.parse(input);
  if (tool.selection.kind === "capability") {
    await claimToolCapability(
      authority.claimCapability,
      callId,
      tool.selection.capability,
      execution.kind === "code_mode" ? "code_mode" : "direct_tool",
    );
  }
  const call = {
    callId,
    execution,
    operationId: logicalToolOperationId(execution, callId),
  };
  const settleAction = await beginActionRecord(authority, tool, call);
  let value: unknown;
  try {
    if (prepare !== undefined) {
      const settle = authority.settleEffect ?? settleWithoutSession;
      const prepared = await prepare(request, call);
      progress.changeStep = true;
      value = await settle(prepared);
    } else if (handler !== undefined) {
      progress.changeStep = tool.effect !== "operation";
      value = await handler(request, call);
    } else {
      throw new Error(tool.unavailable);
    }
  } catch (error) {
    await settleAction(actionOutcomeOfError(error, progress.changeStep));
    throw error;
  }
  await settleAction(actionOutcomeOfValue(tool, value));
  return value;
}

type ActionSettle = (outcome: ActivityOutcome) => Promise<void>;

async function beginActionRecord(
  authority: CatalogToolAuthority,
  tool: AnyRegisteredTool,
  call: {
    readonly callId: string;
    readonly execution: CatalogExecutionContext;
  },
): Promise<ActionSettle> {
  const effect = actionEffect(tool);
  let settleRecord: ActionSettle | null = null;
  if (effect !== null && authority.recordAction !== undefined) {
    try {
      settleRecord = await authority.recordAction({
        callId: call.callId,
        tool: tool.name,
        effect,
        executionId:
          call.execution.kind === "code_mode"
            ? call.execution.executionLease.executionId
            : null,
      });
    } catch (error) {
      logActionRecordFailure(tool.name, call.callId, error);
    }
  }
  return async (outcome) => {
    authority.observeCall?.(
      call.callId,
      tool.effect === "read"
        ? {
            tool: tool.name,
            status: outcome.status === "done" ? "done" : "failed",
            reference: null,
          }
        : { tool: tool.name, ...outcome },
    );
    if (settleRecord === null) return;
    try {
      await settleRecord(outcome);
    } catch (error) {
      logActionRecordFailure(tool.name, call.callId, error);
    }
  };
}

async function claimToolCapability(
  claimCapability: HarnessCapabilityClaim,
  callId: string,
  capability: HarnessCapabilityName,
  boundary: "direct_tool" | "code_mode",
): Promise<null> {
  const claimed = await claimCapability({ callId, capability, boundary });
  if (!claimed.ok) {
    throw SPENT_BUDGET_CODES.has(claimed.error.detail)
      ? new CapabilityBudgetError(CAPABILITY_BUDGET_TEXT)
      : new Error(claimed.error.detail);
  }
  return null;
}

function succeededToolOutput(value: unknown): string {
  return JSON.stringify({ success: true, code_mode_value: value ?? null });
}

function failedToolOutput(detail: string): string {
  return JSON.stringify({
    output: boundedText(detail),
    success: false,
    code_mode_value: null,
  });
}

async function authorizedRead(
  output: string,
  status: "succeeded" | "failed" = "succeeded",
): Promise<Variant<AuthorizedHarnessToolResult, "read">> {
  const value = await inlineToolOutput(output);
  return {
    kind: "read",
    output: value,
    authority: { kind: "read", resultDigest: value.digest },
    status,
  };
}

async function authorizedProviderEffect(
  output: string,
  receiptId: string,
): Promise<AuthorizedHarnessToolResult> {
  const value = await inlineToolOutput(output);
  return {
    kind: "provider_effect",
    output: value,
    authority: {
      kind: "provider_effect",
      receiptId,
      resultDigest: value.digest,
    },
    status: "succeeded",
  };
}

async function authorizedSurfaceEffect(
  output: string,
  receiptId: string,
  status: "succeeded" | "failed",
): Promise<AuthorizedHarnessToolResult> {
  const value = await inlineToolOutput(output);
  return {
    kind: "surface_effect",
    output: value,
    authority: {
      kind: "surface_effect",
      receiptId,
      resultDigest: value.digest,
    },
    status,
  };
}

async function inlineToolOutput(output: string): Promise<HarnessToolOutput> {
  return {
    kind: "inline",
    content: [{ kind: "text", text: output }],
    digest: await sha256Hex(output),
  };
}

function logicalToolOperationId(
  execution: CatalogExecutionContext,
  callId: string,
): string {
  return JSON.stringify([
    execution.kind === "code_mode" ? "code_mode" : "direct_tool",
    callId,
  ]);
}

function boundedText(value: string): string {
  const bytes = ENCODER.encode(value);
  if (bytes.byteLength <= MAX_FAILURE_BYTES) {
    return value;
  }
  const prefix = new TextDecoder().decode(bytes.slice(0, MAX_FAILURE_BYTES));
  return `${prefix}\n[output truncated from ${bytes.byteLength} bytes]`;
}

function logActionRecordFailure(
  tool: string,
  callId: string,
  error: unknown,
): void {
  console.warn("embedded_harness.action_record_failed", {
    tool,
    callId,
    detail: errorMessage(error),
  });
}

function logCapabilityFailure(
  tool: HarnessToolDefinition["name"],
  callId: string,
  error: unknown,
): void {
  console.warn("embedded_harness.capability_failed", {
    tool,
    callId,
    detail: errorMessage(error),
  });
}
