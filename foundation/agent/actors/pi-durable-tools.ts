import { textLimit } from "@kiji-kinetics/contract-schema";
import {
  CodeModeResult,
  type PendingCodeModeReceipt,
  type AuthorizedResult,
  startCodeModeReceipt,
  readCodeModeReceipt,
  saveCodeModeReceipt,
  completeCodeModeReceipt,
} from "./pi-durable-code-receipt";
import type { Context } from "@earendil-works/chord/context";
import type {
  HarnessNativeCodeMode,
  HarnessToolHost,
  HarnessToolDefinition,
} from "./embedded-harness";
import type {
  AuthorizedHarnessToolResult,
  CodeModeExecutionOutcome,
} from "@kiji-kinetics/contracts";
import {
  AgentDoc,
  NestedCallDoc,
  defineDoc,
  defineTool,
  type ToolRegistration,
  type ToolExecutionApi,
  type ToolExecutionResult,
  type ToolPark,
  type TaskId,
  type Tx,
} from "@earendil-works/pi-durable";
import { createCodemodeTool } from "@earendil-works/pi-durable/codemode";
import { RemoteCodemodeSandbox } from "@earendil-works/pi-codemode/portable";
import type { JsonValue } from "@earendil-works/chord/json";
import type { HarnessCodeModeExecutionLease } from "@kiji-kinetics/agent-tools/catalog/types";
import { Type } from "typebox";
import { refuseChangedToolArguments } from "./pi-tool-arguments";
import {
  canonicalJson,
  errorMessage,
  isRecord,
  isString,
  parseJsonOrNull,
  sha256Hex,
} from "@kiji-kinetics/std";
import type { Variant } from "@kiji-kinetics/type-utils";
import { CodeModeAdmissionFrozenError } from "@kiji-kinetics/agent-tools/catalog/types";
import { PERMISSION_REQUEST_TOOL_NAME } from "@kiji-kinetics/agent-tools/catalog/permission";
import { PAGE_READ_TOOL_NAME } from "@kiji-kinetics/agent-tools/reads/page-read";
import { MAX_CODE_MODE_SOURCE_BYTES } from "@kiji-kinetics/agent-tools/catalog/code-mode";
import { rankTools } from "@kiji-kinetics/agent-tools/catalog/tool-search";
import { PictureToolResult } from "@kiji-kinetics/agent-tools/picture-result";
import { StructuredToolResult } from "@kiji-kinetics/agent-tools/structured-result";
import type { ToolCallSummary } from "@kiji-kinetics/agent-tools/action-record";
import {
  ACTIVITY_REFERENCE_KINDS,
  ACTIVITY_STATUSES,
} from "@kiji-kinetics/operations/activity";
import type { PiToolRules } from "./pi-tool-replay";
import {
  foundToolsText,
  TOOL_SEARCH_NAME,
  type FoundToolDelivery,
} from "./pi-found-tools";
import { renderHarnessHistoryContent } from "./harness-history";
import {
  governCodeModeRemote,
  type CodeModeExchangeDenial,
  type CodeModeExchangeGate,
  type CodeModeRemoteCall,
  type CodeModeRemoteTerminal,
} from "./code-mode-governed-remote";
import { CODE_MODE_PILOT_BUDGET } from "./code-mode-budget";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn, withSpan } from "@kiji-kinetics/kernel/observability";
import { CODE_MODE_SANDBOX_MEMORY_BYTES } from "../code-mode-sandbox/limits";

type EnabledCodeMode = Variant<HarnessNativeCodeMode, "enabled">;

type LiveExecution = {
  readonly lease: HarnessCodeModeExecutionLease;
  readonly calls: Set<Promise<void>>;
  closed: boolean;
  denial: CodeModeExchangeDenial | null;
  unconfirmed: boolean;
};

type ToolState = {
  readonly host: HarnessToolHost;
  readonly preflight: () => void | Promise<void>;
  readonly turnId: string;
  readonly rules: (name: string) => PiToolRules;
  readonly foundTools: FoundToolDelivery;
  readonly executions: Map<string, PromiseWithResolvers<LiveExecution>>;
};

type CodeStore = {
  execution:
    { kind: "none" } | { kind: "used"; turnId: string; harnessTaskId: TaskId };
};
const CodeModeStore = defineDoc<CodeStore>({
  kind: "pantry.codemode.store",
  version: 1,
  scope: "conversation",
  history: "rewindable",
  fork: "asOf",
  initial: emptyStore,
  checkpointWhen: alwaysCheckpoint,
});

function emptyStore(): CodeStore {
  return { execution: { kind: "none" } };
}
function alwaysCheckpoint() {
  return true;
}
function toolName(tool: { name: string }) {
  return tool.name;
}

const WHOLE_CATALOG_TOOLS = 16;
const WHOLE_CATALOG_BYTES = 12 * 1024;
const MAX_CODE_MODE_RESULT_BYTES = CODE_MODE_PILOT_BUDGET.maxOutputBytes;

export function wholeCatalogEnabled(
  definitions: readonly HarnessToolDefinition[],
  rules: ToolState["rules"],
): boolean {
  const added = definitions.filter(
    ({ name }) => !isInitialHostToolName(name) && !isSearchedTool(rules(name)),
  );
  return (
    added.length <= WHOLE_CATALOG_TOOLS &&
    new TextEncoder().encode(JSON.stringify(added)).byteLength <=
      WHOLE_CATALOG_BYTES
  );
}

export function isInitialHostToolName(name: string): boolean {
  return name === PERMISSION_REQUEST_TOOL_NAME || name === PAGE_READ_TOOL_NAME;
}

export function isSearchedTool({ search }: Pick<PiToolRules, "search">) {
  return search !== null;
}

/** Each word that the tool search reads for a tool, beside its name. */
function searchWordsOf({
  search,
  words,
}: Pick<PiToolRules, "search" | "words">): string | null {
  return search === null && words === null
    ? null
    : `${search ?? ""} ${words ?? ""}`.trim();
}

export function createDurableHostTools(
  host: HarnessToolHost,
  preflight: ToolState["preflight"],
  turnId: string,
  rules: ToolState["rules"],
  foundTools: FoundToolDelivery,
): ToolRegistration[] {
  const state: ToolState = {
    host,
    preflight,
    turnId,
    rules,
    foundTools,
    executions: new Map(),
  };
  return [
    ...host.definitions.map(hostTool.bind(null, state)),
    defineTool({
      name: TOOL_SEARCH_NAME,
      description:
        "Find tools that this turn does not list, and enable the matches for the next calls. What each page of the Portal shows has a read here, such as what waits for a person or the work of the other agents. Search with the words of the person, in English or Japanese, before you say that you cannot see something.",
      parameters: Type.Object({
        query: textLimit(Type.String({ minLength: 1, maxLength: 512 })),
        limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 20 })),
      }),
      callers: ["model"],
      replay: "safe",
      execute: searchTools.bind(null, state),
    }),
    defineTool({
      name: "codemode",
      description: CODE_MODE_DESCRIPTION,
      parameters: Type.Object({
        code: textLimit(
          Type.String({
            minLength: 1,
            maxLength: MAX_CODE_MODE_SOURCE_BYTES,
          }),
          "utf8_bytes",
        ),
      }),
      callers: ["model"],
      replay: "safe",
      executionMode: "sequential",
      execute: (args, api, context) =>
        withSpan("tool.call", { "gen_ai.tool.name": "codemode" }, () =>
          executeCode(state, args, api, context),
        ),
    }),
  ];
}

const CODE_MODE_DESCRIPTION =
  "Run bounded JavaScript with discovered tools, text(), store(key, value), and load(key). One attempt is allowed per accepted turn. Await tool calls before using their results. commerce_entity_context resolves with an object. Every other tool resolves with text: when that text is JSON, read it with JSON.parse. A failed tool call rejects.";

function hostTool(
  state: ToolState,
  definition: HarnessToolDefinition,
): ToolRegistration {
  const rules = state.rules(definition.name);
  const common = {
    name: definition.name,
    description: definition.description,
    parameters: Type.Unsafe(definition.parameters),
    prepareArguments: refuseChangedToolArguments.bind(
      null,
      definition.parameters,
    ),
    replay: rules.replay,
    execute: (args: unknown, api: ToolExecutionApi, context: Context) =>
      withSpan("tool.call", { "gen_ai.tool.name": definition.name }, () =>
        executeHostTool(state, definition.name, args, api, context),
      ),
  };
  if (rules.modelOnly) return defineTool({ ...common, callers: ["model"] });
  if (rules.structuredOutput !== undefined)
    return defineTool({
      ...common,
      structuredOutputSchema: rules.structuredOutput,
    });
  return defineTool(common);
}

async function executeHostTool(
  state: ToolState,
  name: string,
  args: unknown,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  await state.preflight();
  const parentCallId = await nestedParentCallId(api, context);
  return parentCallId === null
    ? executeDirect(state, name, args, api, context)
    : executeNested(state, name, args, api, context, parentCallId);
}

async function nestedParentCallId(
  api: ToolExecutionApi,
  context: Context,
): Promise<string | null> {
  if (!api.callId.includes("/")) return null;
  const task = await api.getTask(api.taskId, context);
  const input: unknown = task?.input;
  return isRecord(input) &&
    input.kind === "nested" &&
    typeof input.parentCallId === "string"
    ? input.parentCallId
    : null;
}

async function executeDirect(
  state: ToolState,
  name: string,
  args: unknown,
  api: ToolExecutionApi,
  context: Context,
): Promise<ToolExecutionResult> {
  const result = await state.host.executeTool(
    name,
    JSON.stringify(args),
    api.callId,
  );
  await state.preflight();
  context.abortSignal?.throwIfAborted();
  const authorized = authorizedResult(result);
  if (state.rules(name).structuredOutput === undefined) return authorized;
  return result instanceof StructuredToolResult
    ? { ...authorized, structuredOutput: jsonValue(result.structuredContent) }
    : { ...authorized, isError: true };
}

async function executeNested(
  state: ToolState,
  name: string,
  args: unknown,
  api: ToolExecutionApi,
  context: Context,
  parentCallId: string,
): Promise<ToolExecutionResult> {
  const mode = state.host.codeMode;
  if (mode.kind !== "enabled")
    return nestedFailure("Code Mode is unavailable", [], refusedCall(name));
  const execution = await liveExecution(state, parentCallId, context);
  const callId = `call_${await sha256Hex(api.callId)}`;
  const input = JSON.stringify(args);
  if (execution.closed)
    return nestedFailure("The script has ended", [], refusedCall(name));
  const call = Promise.withResolvers<void>();
  execution.calls.add(call.promise);
  try {
    return await executeClaimedCall(
      state,
      mode,
      execution,
      name,
      input,
      callId,
      context,
    );
  } finally {
    call.resolve();
  }
}

async function executeClaimedCall(
  state: ToolState,
  mode: EnabledCodeMode,
  execution: LiveExecution,
  name: string,
  input: string,
  callId: string,
  context: Context,
): Promise<ToolExecutionResult> {
  try {
    await mode.admission.claim(
      execution.lease,
      callId,
      new TextEncoder().encode(input).byteLength,
    );
  } catch (error) {
    execution.unconfirmed = true;
    if (error instanceof CodeModeAdmissionFrozenError)
      execution.denial ??= {
        code: "code_mode_admission_frozen",
        reason: "Code Mode admission is frozen, so no new capability call runs",
      };
    return nestedFailure(errorMessage(error), [], refusedCall(name));
  }
  let result: AuthorizedHarnessToolResult | null = null;
  let failure: string | null = null;
  let outputBytes = 0;
  try {
    result = await mode.executeTool(execution.lease, name, input, callId);
    requireTrustedResult(result);
    outputBytes = new TextEncoder().encode(
      JSON.stringify(result.output),
    ).byteLength;
  } catch (error) {
    failure = errorMessage(error);
  }
  try {
    await mode.admission.complete(execution.lease, callId, outputBytes);
  } catch (error) {
    execution.unconfirmed = true;
    failure ??= errorMessage(error);
  }
  await state.preflight();
  context.abortSignal?.throwIfAborted();
  const sources = mode.claimedCapabilities(callId);
  const summary =
    mode.callSummary(callId) ??
    (result?.status === "succeeded"
      ? { tool: name, status: "done" as const, reference: null }
      : refusedCall(name));
  return result === null || failure !== null
    ? nestedFailure(failure ?? "Tool call failed", sources, summary)
    : nestedResult(result, sources, summary);
}

function refusedCall(tool: string): ToolCallSummary {
  return { tool, status: "failed", reference: null };
}

function liveExecution(
  state: ToolState,
  parentCallId: string,
  context: Context,
): Promise<LiveExecution> {
  const signal = context.abortSignal;
  if (signal === undefined) return executionEntry(state, parentCallId).promise;
  signal.throwIfAborted();
  const aborted = Promise.withResolvers<never>();
  const abort = rejectAborted.bind(null, aborted, signal);
  signal.addEventListener("abort", abort, { once: true });
  return Promise.race([
    executionEntry(state, parentCallId).promise,
    aborted.promise,
  ]).finally(signal.removeEventListener.bind(signal, "abort", abort));
}

function rejectAborted(
  aborted: PromiseWithResolvers<never>,
  signal: AbortSignal,
): void {
  aborted.reject(signal.reason);
}

function executionEntry(
  state: ToolState,
  callId: string,
): PromiseWithResolvers<LiveExecution> {
  let entry = state.executions.get(callId);
  if (entry === undefined) {
    entry = Promise.withResolvers<LiveExecution>();
    entry.promise.catch(ignore);
    state.executions.set(callId, entry);
  }
  return entry;
}

function ignore(): void {}

type NestedDetails = {
  pantryAuthority: AuthorizedHarnessToolResult["authority"];
  pantryOutput: AuthorizedHarnessToolResult["output"];
  pantryStatus: AuthorizedHarnessToolResult["status"];
  pantrySources: readonly string[];
  pantryCall: ToolCallSummary;
};

function nestedResult(
  result: AuthorizedHarnessToolResult,
  sources: readonly string[],
  call: ToolCallSummary,
): ToolExecutionResult {
  const details = nestedDetails({
    pantryAuthority: result.authority,
    pantryOutput: result.output,
    pantryStatus: result.status,
    pantrySources: sources,
    pantryCall: call,
  });
  const text = toolText(result);
  if (result instanceof StructuredToolResult)
    return {
      output: [{ type: "text", text }],
      structuredOutput: jsonValue(result.structuredContent),
      isError: result.status === "failed",
      details,
    };
  return result.status === "failed"
    ? {
        output: [{ type: "text", text: failureText(text) }],
        isError: true,
        details,
      }
    : { output: [{ type: "text", text: scriptText(text) }], details };
}

async function nestedFailure(
  message: string,
  sources: readonly string[],
  call: ToolCallSummary,
): Promise<ToolExecutionResult> {
  const digest = await sha256Hex(message);
  return {
    output: [{ type: "text", text: message }],
    isError: true,
    details: nestedDetails({
      pantryAuthority: { kind: "read", resultDigest: digest },
      pantryOutput: {
        kind: "inline",
        content: [{ kind: "text", text: message }],
        digest,
      },
      pantryStatus: "failed",
      pantrySources: sources,
      pantryCall: call,
    }),
  };
}

function nestedDetails(details: NestedDetails): JsonValue {
  return jsonValue(details);
}

function scriptText(text: string): string {
  const envelope = parseJsonOrNull(text);
  if (!isRecord(envelope) || !Object.hasOwn(envelope, "code_mode_value"))
    return text;
  const value = envelope.code_mode_value;
  return typeof value === "string" ? value : (JSON.stringify(value) ?? "null");
}

function failureText(text: string): string {
  const envelope = parseJsonOrNull(text);
  return isRecord(envelope) &&
    envelope.success === false &&
    typeof envelope.output === "string"
    ? envelope.output
    : text;
}

async function searchTools(
  state: ToolState,
  args: { query: string; limit?: number },
  api: ToolExecutionApi,
  context: Context,
) {
  await state.preflight();
  const matches = rankTools(
    args.query,
    state.host.definitions.map((definition) => ({
      name: definition.name,
      description: definition.description,
      search: searchWordsOf(state.rules(definition.name)),
      definition,
    })),
    args.limit ?? 8,
  ).map(({ definition }) => definition);
  const agent = await api.agent(context);
  const result = await readResult(
    foundToolsText(
      matches,
      state.foundTools,
      new Set(agent.tools.map(toolName)),
    ),
  );
  return {
    ...receiptToolResult(result),
    control: { addTools: matches.map(toolName) },
  };
}

async function executeCode(
  state: ToolState,
  args: { code: string },
  api: ToolExecutionApi,
  context: Context,
) {
  await state.preflight();
  const stored = await api.snapshot(CodeModeResult, api.taskId, context);
  const saved = stored === undefined ? null : readCodeModeReceipt(stored.state);
  if (saved?.kind === "completed") {
    await api.commit(removeCodeModeTool.bind(null, api), context);
    return receiptToolResult(saved.result);
  }
  if (saved?.kind === "pending_settlement")
    return settleSavedExecution(state, api, saved, context);
  const mode = state.host.codeMode;
  if (mode.kind !== "enabled") throw new Error("Code Mode is unavailable");
  if (
    new TextEncoder().encode(args.code).byteLength > MAX_CODE_MODE_SOURCE_BYTES
  )
    throw new Error("Code Mode source exceeds its limit");
  if (saved?.kind !== "started")
    await api.commit(startExecution.bind(null, state.turnId, api), context);
  if (mode.sandbox === null)
    return failBeforeAdmission(
      api,
      context,
      "Code Mode sandbox is unavailable",
    );
  let admitted;
  try {
    admitted = await mode.admission.begin(args.code, api.callId);
  } catch (error) {
    if (saved?.kind === "started") throw error;
    return failBeforeAdmission(api, context, String(error));
  }
  const lease: HarnessCodeModeExecutionLease = {
    executionId: admitted.executionId,
    leaseId: admitted.leaseId,
  };
  const run = admitted.runnable
    ? await runScript(state, mode, mode.sandbox, args, api, context, {
        lease,
        deadlineAt: admitted.executionDeadlineAt,
      })
    : incompatibleRun();
  await state.preflight();
  context.abortSignal?.throwIfAborted();
  if (run.observed.denial?.code === "code_mode_lease_stale")
    throw new Error("Code Mode execution lease is stale");
  if (saved?.kind === "started" || run.unconfirmedCalls)
    await mode.admission.abandon(lease);
  const outcome = executionOutcome(run);
  if (outcome !== "succeeded") logScriptFailure(lease, outcome, run);
  const content = boundedContent(run, outcome);
  const text = JSON.stringify({
    content,
    nestedResults:
      run.observed.denial?.code === "code_mode_access_denied"
        ? []
        : await nestedResults(api, context, run.result),
  });
  const digest = await sha256Hex(text);
  const authorized: PendingCodeModeReceipt["authorized"] = {
    content: [
      ...content,
      {
        type: "text",
        text: scriptCallList(await scriptCalls(api, context, run.result)),
      },
      { type: "text", text: CODE_MODE_FINISHED },
    ],
    details: {
      pantryOutput: {
        kind: "inline",
        content: [{ kind: "text", text }],
        digest,
      },
      pantryAuthority: {
        kind: "code_execution",
        receiptId: lease.executionId,
        resultDigest: digest,
      },
    },
    isError: outcome !== "succeeded",
  };
  const pending: PendingCodeModeReceipt = {
    kind: "pending_settlement",
    lease,
    outcome,
    outputBytes: new TextEncoder().encode(text).byteLength,
    authorized,
  };
  await api.commit(
    saveCodeModeReceipt.bind(null, pending, api.taskId),
    context,
  );
  return settleSavedExecution(state, api, pending, context);
}

type Observed = {
  denial: CodeModeExchangeDenial | null;
  terminal: CodeModeRemoteTerminal | null;
};

type ScriptRun = {
  readonly result: ToolExecutionResult | null;
  readonly failure: string | null;
  readonly observed: Observed;
  readonly unconfirmedCalls: boolean;
};

async function runScript(
  state: ToolState,
  mode: EnabledCodeMode,
  sandboxRemote: NonNullable<EnabledCodeMode["sandbox"]>,
  args: { code: string },
  api: ToolExecutionApi,
  context: Context,
  execution: {
    readonly lease: HarnessCodeModeExecutionLease;
    readonly deadlineAt: number;
  },
): Promise<ScriptRun> {
  const observed: Observed = { denial: null, terminal: null };
  const live: LiveExecution = {
    lease: execution.lease,
    calls: new Set(),
    closed: false,
    denial: null,
    unconfirmed: false,
  };
  const sandbox = new RemoteCodemodeSandbox({
    remote: governCodeModeRemote({
      remote: sandboxRemote.bind(null, execution.lease.executionId),
      gate: exchangeGate(state, mode, live, api, context, observed),
      deadlineAt: execution.deadlineAt,
      now: Date.now,
    }),
    memoryLimitBytes: CODE_MODE_SANDBOX_MEMORY_BYTES,
  });
  const native = createCodemodeTool({ sandbox, models: false });
  executionEntry(state, api.callId).resolve(live);
  let ran: Pick<ScriptRun, "result" | "failure">;
  try {
    const outcome = await native.execute({ code: args.code }, api, context);
    ran = isToolPark(outcome)
      ? { result: null, failure: CODE_MODE_PARK_FAILURE }
      : { result: outcome, failure: null };
  } catch (error) {
    ran = { result: null, failure: errorMessage(error) };
  } finally {
    live.closed = true;
    state.executions.delete(api.callId);
    await Promise.allSettled([...live.calls]);
    await sandbox.close().catch(ignore);
  }
  return { ...ran, observed, unconfirmedCalls: live.unconfirmed };
}

const CODE_MODE_PARK_FAILURE =
  "Code Mode parked the script, and this host does not resume a parked script";

function isToolPark(
  outcome: ToolExecutionResult | ToolPark,
): outcome is ToolPark {
  return outcome.kind !== undefined;
}

function incompatibleRun(): ScriptRun {
  return {
    result: null,
    failure:
      "The script cannot resume: the tools of this runtime differ from the tools that it started with.",
    observed: {
      denial: {
        code: "code_mode_catalog_changed",
        reason: "The admitted catalog or policy differs from the current one",
      },
      terminal: null,
    },
    unconfirmedCalls: false,
  };
}

function exchangeGate(
  state: ToolState,
  mode: EnabledCodeMode,
  live: LiveExecution,
  api: ToolExecutionApi,
  context: Context,
  observed: Observed,
): CodeModeExchangeGate {
  return {
    admitStart: requireLease.bind(null, state),
    admitCall: requireLease.bind(null, state),
    admitResult: admitResult.bind(null, state, mode, live, api, context),
    denied(denial) {
      observed.denial ??= denial;
    },
    ended(terminal) {
      observed.terminal ??= terminal;
    },
  };
}

async function requireLease(
  state: ToolState,
): Promise<CodeModeExchangeDenial | null> {
  try {
    await state.preflight();
    return null;
  } catch (error) {
    return { code: "code_mode_lease_stale", reason: errorMessage(error) };
  }
}

async function admitResult(
  state: ToolState,
  mode: EnabledCodeMode,
  live: LiveExecution,
  api: ToolExecutionApi,
  context: Context,
  call: CodeModeRemoteCall,
): Promise<CodeModeExchangeDenial | null> {
  const stale = await requireLease(state);
  if (stale !== null) return stale;
  if (live.denial !== null) return live.denial;
  if (call.target === "global") return null;
  const nested = await api.snapshot(
    NestedCallDoc,
    api.taskId,
    `c${call.id}`,
    context,
  );
  const sources = recordedSources(nested?.result);
  if (sources === null)
    return {
      code: "code_mode_access_denied",
      reason: `The result of ${call.name} has no recorded sources`,
    };
  const authorized = await mode
    .authorizeSources(sources)
    .catch(rejectedSources);
  return authorized.ok
    ? null
    : {
        code: "code_mode_access_denied",
        reason: `The sources of ${call.name} are not readable: ${authorized.error.detail}`,
      };
}

function rejectedSources(error: unknown) {
  return { ok: false as const, error: { detail: errorMessage(error) } };
}

function recordedSources(result: unknown): readonly string[] | null {
  if (!isRecord(result)) return null;
  const details = result.details;
  if (!isRecord(details)) return result.isError === true ? [] : null;
  const sources = details.pantrySources;
  return Array.isArray(sources) && sources.every(isString) ? sources : null;
}

function logScriptFailure(
  lease: HarnessCodeModeExecutionLease,
  outcome: CodeModeExecutionOutcome,
  run: ScriptRun,
): void {
  const { denial, terminal } = run.observed;
  const message = [
    run.failure,
    ...(run.result?.output ?? []).map((item) =>
      item.type === "text" ? item.text : null,
    ),
  ].find((text) => text !== null);
  traceWarn("code_mode.script_failed", {
    requestId: newRequestId(),
    execution_id: lease.executionId,
    outcome,
    denial_code: denial?.code ?? null,
    terminal: terminal?.kind ?? null,
    terminal_error: terminal?.kind === "failure" ? terminal.error : null,
    error_class: message?.match(/\b[A-Z][A-Za-z]{0,40}Error\b/u)?.[0] ?? null,
    pi_failed_outside_script: run.result === null,
  });
}

function executionOutcome(run: ScriptRun): CodeModeExecutionOutcome {
  if (run.result !== null && run.result.isError !== true) return "succeeded";
  const { denial, terminal } = run.observed;
  if (denial !== null)
    switch (denial.code) {
      case "code_mode_deadline_expired":
      case "code_mode_access_denied":
      case "code_mode_discovery_limit":
      case "code_mode_argument_limit":
      case "code_mode_journal_limit":
        return "organisation_failed";
      case "code_mode_lease_stale":
      case "code_mode_catalog_changed":
      case "code_mode_protocol_invalid":
      case "code_mode_admission_frozen":
        return "platform_failed";
      default:
        return denial.code satisfies never;
    }
  if (terminal === null) return "platform_failed";
  switch (terminal.kind) {
    case "done":
      return "organisation_failed";
    case "failure":
      return terminal.error === "timeout"
        ? "organisation_failed"
        : "platform_failed";
    case "crash":
    case "transport":
      return "platform_failed";
    default:
      return terminal satisfies never;
  }
}

type ResultContent = PendingCodeModeReceipt["authorized"]["content"];

const NO_OUTPUT_FILE = /\n*\[Could not save the full output: [^\]]*\]/gu;

function boundedContent(
  run: ScriptRun,
  outcome: CodeModeExecutionOutcome,
): ResultContent {
  const content: ResultContent = [];
  for (const item of run.result?.output ?? [])
    content.push(
      item.type === "text"
        ? { type: "text", text: item.text.replace(NO_OUTPUT_FILE, "") }
        : { type: "image", data: item.data, mimeType: item.mimeType },
    );
  if (run.failure !== null) content.push({ type: "text", text: run.failure });
  if (outcome !== "succeeded" && run.observed.denial !== null)
    content.push({
      type: "text",
      text: `Code Mode stopped the script: ${run.observed.denial.reason}.`,
    });
  const bytes = new TextEncoder().encode(JSON.stringify(content)).byteLength;
  return bytes <= MAX_CODE_MODE_RESULT_BYTES
    ? content
    : [
        {
          type: "text",
          text: `Code Mode output exceeded its limit of ${MAX_CODE_MODE_RESULT_BYTES} bytes. Return a smaller result.`,
        },
      ];
}

type NestedResult = {
  callId: string;
  tool: string;
  result: JsonValue;
};

async function nestedResults(
  api: ToolExecutionApi,
  context: Context,
  result: ToolExecutionResult | null,
): Promise<NestedResult[]> {
  const details = result?.details;
  const calls =
    isRecord(details) && Array.isArray(details.calls) ? details.calls : [];
  const results: NestedResult[] = [];
  for (const call of calls) {
    if (!isRecord(call) || typeof call.id !== "number") continue;
    const nested = await api.snapshot(
      NestedCallDoc,
      api.taskId,
      `c${call.id}`,
      context,
    );
    const recorded: unknown = nested?.result?.details;
    if (
      !isRecord(recorded) ||
      !isRecord(recorded.pantryAuthority) ||
      !isRecord(recorded.pantryOutput)
    )
      continue;
    results.push({
      callId: `call_${await sha256Hex(`${api.callId}/c${call.id}`)}`,
      tool: typeof call.name === "string" ? call.name : "",
      result: jsonValue({
        kind: recorded.pantryAuthority.kind,
        status: recorded.pantryStatus,
        output: recorded.pantryOutput,
        authority: recorded.pantryAuthority,
      }),
    });
  }
  return results;
}

const MAX_PROBED_SCRIPT_CALLS = 32;
const MAX_LISTED_SCRIPT_CALLS = 16;
const MAX_SCRIPT_CALL_LIST_BYTES = 2 * 1024;
const MAX_LISTED_ID_CHARS = 160;

async function scriptCalls(
  api: ToolExecutionApi,
  context: Context,
  result: ToolExecutionResult | null,
): Promise<ToolCallSummary[]> {
  const details = result?.details;
  const listed =
    isRecord(details) && Array.isArray(details.calls) ? details.calls : null;
  const candidates: { id: number; name: string | null }[] = [];
  if (listed === null)
    for (let id = 1; id <= MAX_PROBED_SCRIPT_CALLS; id += 1)
      candidates.push({ id, name: null });
  else
    for (const call of listed)
      if (isRecord(call) && typeof call.id === "number")
        candidates.push({
          id: call.id,
          name: typeof call.name === "string" ? call.name : null,
        });
  const calls: ToolCallSummary[] = [];
  for (const candidate of candidates) {
    const nested = await api.snapshot(
      NestedCallDoc,
      api.taskId,
      `c${candidate.id}`,
      context,
    );
    if (nested?.taskId === undefined) continue;
    const recorded = recordedCall(nested.result?.details);
    if (recorded !== null) {
      calls.push(recorded);
      continue;
    }
    const tool =
      candidate.name ?? (await nestedCallName(api, context, nested.taskId));
    if (tool === null) continue;
    calls.push({
      tool,
      status: nested.result === undefined ? "unknown" : "failed",
      reference: null,
    });
  }
  return calls;
}

async function nestedCallName(
  api: ToolExecutionApi,
  context: Context,
  taskId: TaskId,
): Promise<string | null> {
  const task = await api.getTask(taskId, context);
  const input: unknown = task?.input;
  return isRecord(input) &&
    isRecord(input.call) &&
    typeof input.call.name === "string"
    ? input.call.name
    : null;
}

function recordedCall(details: unknown): ToolCallSummary | null {
  const call = isRecord(details) ? details.pantryCall : null;
  if (!isRecord(call) || typeof call.tool !== "string") return null;
  const status = ACTIVITY_STATUSES.find((entry) => entry === call.status);
  if (status === undefined) return null;
  const reference = call.reference;
  const kind = isRecord(reference)
    ? ACTIVITY_REFERENCE_KINDS.find((entry) => entry === reference.kind)
    : undefined;
  return {
    tool: call.tool,
    status,
    reference:
      isRecord(reference) &&
      kind !== undefined &&
      typeof reference.id === "string"
        ? { kind, id: reference.id }
        : null,
  };
}

function scriptCallList(calls: readonly ToolCallSummary[]): string {
  if (calls.length === 0) return "This script made no tool call.";
  const encoder = new TextEncoder();
  const rows: string[] = [];
  let bytes = 0;
  for (const call of calls.slice(0, MAX_LISTED_SCRIPT_CALLS)) {
    const row = JSON.stringify({
      tool: call.tool,
      status: call.status,
      ...(call.reference === null
        ? {}
        : {
            [call.reference.kind]: call.reference.id.slice(
              0,
              MAX_LISTED_ID_CHARS,
            ),
          }),
    });
    bytes += encoder.encode(row).byteLength + 1;
    if (bytes > MAX_SCRIPT_CALL_LIST_BYTES) break;
    rows.push(row);
  }
  const more =
    rows.length < calls.length
      ? ` ${calls.length - rows.length} more calls are not listed; activity_read lists each call that is not a read.`
      : "";
  return `Tool calls that this script made, in call order (status: done, staged, failed or unknown): [${rows.join(",")}].${more}`;
}

async function failBeforeAdmission(
  api: ToolExecutionApi,
  context: Context,
  reason: string,
) {
  const failed = {
    ...(await readResult(`${reason}\n${CODE_MODE_FINISHED}`)),
    isError: true,
  };
  await api.commit(completeExecution.bind(null, api, failed), context);
  return receiptToolResult(failed);
}

async function settleSavedExecution(
  state: ToolState,
  api: ToolExecutionApi,
  saved: PendingCodeModeReceipt,
  context: Context,
) {
  if (state.host.codeMode.kind !== "enabled")
    throw new Error("Code Mode settlement is unavailable");
  await state.preflight();
  await state.host.codeMode.admission.settle(
    saved.lease,
    saved.outcome,
    saved.outputBytes,
  );
  await api.commit(
    completeExecution.bind(null, api, saved.authorized),
    context,
  );
  return receiptToolResult(saved.authorized);
}

const CODE_MODE_FINISHED =
  "Code Mode is finished for this accepted turn. Please do not retry Code Mode admission. Use discovered direct tools for further permitted reads. A new accepted turn can use Code Mode again.";

async function startExecution(turnId: string, api: ToolExecutionApi, tx: Tx) {
  await startCodeModeReceipt(tx, api.taskId);
  const store = await tx.doc(CodeModeStore, api.conversationId);
  if (store.execution.kind === "used" && store.execution.turnId === turnId)
    throw new Error("Code Mode already used in this turn");
  store.execution = { kind: "used", turnId, harnessTaskId: api.taskId };
}

async function completeExecution(
  api: ToolExecutionApi,
  authorized: PendingCodeModeReceipt["authorized"],
  tx: Tx,
) {
  await removeCodeModeTool(api, tx);
  await completeCodeModeReceipt(tx, api.taskId, authorized);
}

async function removeCodeModeTool(api: ToolExecutionApi, tx: Tx) {
  const agent = await tx.doc(AgentDoc, api.conversationId);
  if (Array.isArray(agent.tools))
    agent.tools = agent.tools.filter(isDirectTool);
  else
    agent.tools = {
      remove: [...new Set([...(agent.tools?.remove ?? []), "codemode"])],
    };
}

function toolText(result: AuthorizedHarnessToolResult) {
  return result.output.kind === "artifact"
    ? result.output.preview
    : result.output.content.map(renderHarnessHistoryContent).join("\n");
}
function requireTrustedResult(result: AuthorizedHarnessToolResult): void {
  if (
    result.kind !== result.authority.kind ||
    result.output.digest !== result.authority.resultDigest
  )
    throw new Error("Invalid trusted tool result");
}
function authorizedResult(
  result: AuthorizedHarnessToolResult,
): ToolExecutionResult {
  requireTrustedResult(result);
  const pictures = result instanceof PictureToolResult ? result.pictures : [];
  return {
    output: [
      { type: "text", text: toolText(result) },
      ...pictures.map((picture) => ({ type: "image" as const, ...picture })),
    ],
    details: {
      pantryAuthority: result.authority,
      pantryOutput: JSON.parse(canonicalJson(result.output)),
    },
    isError: result.status === "failed",
  };
}
function receiptToolResult(result: AuthorizedResult): ToolExecutionResult {
  return {
    output: result.content,
    details: result.details,
    isError: result.isError,
  };
}
async function readResult(text: string): Promise<AuthorizedResult> {
  const digest = await sha256Hex(text);
  return {
    content: [{ type: "text", text }],
    details: {
      pantryAuthority: { kind: "read", resultDigest: digest },
      pantryOutput: {
        kind: "inline",
        content: [{ kind: "text", text }],
        digest,
      },
    },
    isError: false,
  };
}

function jsonValue(value: unknown): JsonValue {
  return JSON.parse(canonicalJson(value));
}

function isDirectTool(name: string): boolean {
  return name !== "codemode";
}
