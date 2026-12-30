import {
  parseCaseExecutionCaseList,
  parseCaseTimelineDay,
  parseScheduleRunsDay,
  parseEvalCommandReceipt,
  parseEvalListResponse,
  parseEvalRunListResponse,
  parseEvalSenderChoicesResponse,
  parseMemoryCommandReceipt,
  parseMemoryListResponse,
  type CaseExecutionCaseRef,
  type CaseTimelineDay,
  type ScheduleRunsDay,
  type EvalCommand,
  type EvalCommandReceipt,
  type EvalRoute,
  type EvalRunView,
  type EvalSenderChoice,
  type EvalView,
  type MemoryCommand,
  type MemoryCommandReceipt,
  type MemoryView,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";
import type { Language } from "@kiji-kinetics/std/language";
import { parseEntityRef } from "@kiji-kinetics/commerce-client";

import {
  parseAgentOperationsResponse,
  type AgentDefinition,
} from "@kiji-kinetics/commerce-control-api/portal/agent-operations";
import { type Skill } from "@kiji-kinetics/control-api";
import {
  ControlApiError,
  lastControlRead,
} from "@kiji-kinetics/control/portal/control-client";
import {
  evalsPath,
  memoriesPath,
} from "@kiji-kinetics/control/portal/control-paths";
import { REQUEST_MESSAGES } from "../../request-messages";

/** How the Brain page reaches the control API. A preview supplies its own. */
export type BrainTransport = Readonly<{
  read: (path: string) => Promise<unknown>;
  mutate: (path: string, method: "POST", body: unknown) => Promise<unknown>;
  /**
   * Runs one operation of the gate (FND-12) and gives its outcome: the
   * `requestOperation` of the Portal. A refusal is an error with the words of
   * the operation.
   */
  operate: (
    organisationId: string,
    operation: string,
    input: unknown,
    idempotencyKey: string,
  ) => Promise<Readonly<Record<string, unknown>>>;
}>;

function entityRefOrNull(raw: unknown) {
  try {
    return parseEntityRef(raw);
  } catch {
    return null;
  }
}

/** The Memory this person may inspect. A hidden Memory is not listed. */
export async function readMemories(
  transport: BrainTransport,
  organisationId: string,
): Promise<readonly MemoryView[]> {
  return parseMemoryListResponse(
    await transport.read(memoriesPath(organisationId)),
    entityRefOrNull,
  );
}

/**
 * The Memories and Evals that an earlier visit read in this tab, or null. The
 * page shows them only while it reads both again.
 */
export function lastBrainRead(organisationId: string): Readonly<{
  memories: readonly MemoryView[];
  evals: readonly EvalView[] | null;
}> | null {
  const memories = lastControlRead(memoriesPath(organisationId));
  if (memories === undefined) return null;
  const evals = lastControlRead(evalsPath(organisationId));
  try {
    return {
      memories: parseMemoryListResponse(memories, entityRefOrNull),
      evals: evals === undefined ? null : parseEvalListResponse(evals),
    };
  } catch {
    return null;
  }
}

export async function sendMemoryCommand(
  transport: BrainTransport,
  organisationId: string,
  command: MemoryCommand,
): Promise<MemoryCommandReceipt> {
  const raw = await transport.mutate(
    `${memoriesPath(organisationId)}/commands`,
    "POST",
    command,
  );
  const receipt = isRecord(raw) ? parseMemoryCommandReceipt(raw.receipt) : null;
  if (receipt === null)
    throw new Error("The server returned a receipt this page cannot read.");
  return receipt;
}

/** What to tell the person when a Memory request fails. */
export function memoryErrorMessage(error: unknown, language: Language): string {
  const messages = REQUEST_MESSAGES[language];
  const code =
    error instanceof ControlApiError && isRecord(error.details)
      ? error.details.error
      : null;
  switch (code) {
    case "memory_conflict":
    case "memory_command_conflict":
      return messages.memory.conflict;
    case "memory_unavailable":
      return messages.memory.unavailable;
    case "memory_invalid":
    case "memory_evidence_unsupported":
      return messages.memory.invalid;
    case "memory_capacity_exceeded":
      return messages.memory.capacity;
    default:
      return error instanceof Error ? error.message : messages.requestFailed;
  }
}

/** The Evals this person may inspect. A hidden Eval is not listed. */
export async function readEvals(
  transport: BrainTransport,
  organisationId: string,
): Promise<readonly EvalView[]> {
  return parseEvalListResponse(await transport.read(evalsPath(organisationId)));
}

export async function sendEvalCommand(
  transport: BrainTransport,
  organisationId: string,
  command: EvalCommand,
): Promise<EvalCommandReceipt> {
  const raw = await transport.mutate(
    `${evalsPath(organisationId)}/commands`,
    "POST",
    command,
  );
  const receipt = isRecord(raw) ? parseEvalCommandReceipt(raw.receipt) : null;
  if (receipt === null)
    throw new Error("The server returned a receipt this page cannot read.");
  return receipt;
}

/** The runs of one Eval this person may read, those in progress first. */
export async function readEvalRuns(
  transport: BrainTransport,
  organisationId: string,
  evalId: string,
): Promise<readonly EvalRunView[]> {
  return parseEvalRunListResponse(
    await transport.read(
      `${evalsPath(organisationId)}/${encodeURIComponent(evalId)}/runs`,
    ),
  );
}

/** The verified contacts that a scenario of one Eval can name as its sender. */
export async function readEvalSenderChoices(
  transport: BrainTransport,
  organisationId: string,
  evalId: string,
): Promise<readonly EvalSenderChoice[]> {
  return parseEvalSenderChoicesResponse(
    await transport.read(
      `${evalsPath(organisationId)}/${encodeURIComponent(evalId)}/contacts`,
    ),
  );
}

/** A run of one accepted test, as the Tests page asks for it. */
export type EvalRunRequest = Readonly<{
  evalId: string;
  /** The accepted version that the page shows. */
  revision: number;
  routes: readonly EvalRoute[];
  /** A proposed memory that the run tries beside the memory in use. */
  candidate: Readonly<{ memoryId: string; revision: number }> | null;
}>;

/** Starts one run of a test (`agent_test_run.start`). */
export async function startEvalRun(
  transport: BrainTransport,
  organisationId: string,
  request: EvalRunRequest,
): Promise<void> {
  await transport.operate(
    organisationId,
    "agent_test_run.start",
    {
      testId: request.evalId,
      testRevision: request.revision,
      models: request.routes,
      memoryInUse: true,
      proposedMemoryId: request.candidate?.memoryId ?? null,
      proposedMemoryRevision: request.candidate?.revision ?? null,
    },
    crypto.randomUUID(),
  );
}

/** Cancels one run of a test that is in progress (`agent_test_run.cancel`). */
export async function cancelEvalRun(
  transport: BrainTransport,
  organisationId: string,
  evalId: string,
  runId: string,
): Promise<void> {
  await transport.operate(
    organisationId,
    "agent_test_run.cancel",
    { testId: evalId, runId },
    crypto.randomUUID(),
  );
}

/** What to tell the person when an Eval request fails. */
export function evalErrorMessage(error: unknown, language: Language): string {
  const messages = REQUEST_MESSAGES[language];
  const code =
    error instanceof ControlApiError && isRecord(error.details)
      ? error.details.error
      : null;
  switch (code) {
    case "eval_conflict":
    case "eval_command_conflict":
      return messages.eval.conflict;
    case "eval_unavailable":
      return messages.eval.unavailable;
    case "eval_invalid":
    case "eval_evidence_unsupported":
      return messages.eval.invalid;
    case "eval_capacity_exceeded":
      return messages.eval.capacity;
    default:
      return error instanceof Error ? error.message : messages.requestFailed;
  }
}

function organisationPath(organisationId: string): string {
  return `/v1/control/organisations/${encodeURIComponent(organisationId)}`;
}

/** The playbooks and agents that the Knowledge view lists. It changes neither. */
type AgentKnowledge = Readonly<{
  playbooks: readonly Skill[];
  agents: readonly AgentDefinition[];
}>;

export const NO_AGENT_KNOWLEDGE: AgentKnowledge = { playbooks: [], agents: [] };

/**
 * The playbooks and agents of the Organisation, from the read of the Agents
 * page. A person whom that read refuses gets no rows.
 */
export async function readAgentKnowledge(
  transport: BrainTransport,
  organisationId: string,
): Promise<AgentKnowledge> {
  try {
    const operations = parseAgentOperationsResponse(
      await transport.read(`${organisationPath(organisationId)}/operations`),
    );
    return { playbooks: operations.skills, agents: operations.definitions };
  } catch {
    return NO_AGENT_KNOWLEDGE;
  }
}

/** The Cases this person may know of, newest first. */
export async function readExecutionCases(
  transport: BrainTransport,
  organisationId: string,
): Promise<readonly CaseExecutionCaseRef[]> {
  const raw = await transport.read(
    `${organisationPath(organisationId)}/case-executions`,
  );
  const cases = isRecord(raw)
    ? parseCaseExecutionCaseList({ cases: raw.cases })
    : null;
  if (cases === null)
    throw new Error("The server returned a list this page cannot read.");
  return cases;
}

/** The Cases filed in a window, each as one event of the Activity timeline. */
export async function readCaseTimeline(
  transport: BrainTransport,
  organisationId: string,
  window: Readonly<{ from: number; to: number }>,
): Promise<CaseTimelineDay> {
  const raw = await transport.read(
    `${organisationPath(organisationId)}/case-executions/timeline?from=${String(window.from)}&to=${String(window.to)}`,
  );
  const timeline = isRecord(raw) ? parseCaseTimelineDay(raw.timeline) : null;
  if (timeline === null)
    throw new Error("The server returned a day this page cannot read.");
  return timeline;
}

/** The runs of the agents' schedules in a window, each with its Case. */
export async function readScheduleRuns(
  transport: BrainTransport,
  organisationId: string,
  window: Readonly<{ from: number; to: number }>,
): Promise<ScheduleRunsDay> {
  const raw = await transport.read(
    `${organisationPath(organisationId)}/case-executions/schedule-runs?from=${String(window.from)}&to=${String(window.to)}`,
  );
  const runs = isRecord(raw) ? parseScheduleRunsDay(raw.schedule) : null;
  if (runs === null)
    throw new Error("The server returned schedule runs this page cannot read.");
  return runs;
}

export {
  readCaseExecution,
  readExecutionNode,
  executionErrorMessage,
} from "../../execution-client";
