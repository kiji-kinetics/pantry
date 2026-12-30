import type {
  EvalConfiguration,
  EvalContent,
  EvalRevisionRef,
  EvalRoute,
  EvalTaskKey,
  EvalTaskOutcome,
  EvalTaskResult,
} from "@kiji-kinetics/control-api";
import type { FlowLabel } from "@kiji-kinetics/authority/policy/information-flow/index";
import type { Env } from "@kiji-kinetics/kernel/env";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import type { CreateEvalTurnMemoryReader } from "../memory/memory-service";

export type ConnectorEvalRun = Readonly<{
  runId: string;
  commandId: string;
  eval: EvalRevisionRef;
  caseId: string;
  startedByPersonId: string;
  startedAt: number;
  routes: readonly EvalRoute[];
  configurations: readonly EvalConfiguration[];
  cancelledAt: number | null;
}>;

export type ConnectorEvalTask = EvalTaskKey & Readonly<{ position: number }>;

export type ClaimedEvalTask = Readonly<{
  run: ConnectorEvalRun;
  task: ConnectorEvalTask;
  attempt: number;
}>;

export type SettledEvalTask = Readonly<{
  result: Omit<EvalTaskResult, keyof EvalTaskKey>;
  flowLabel: unknown;
}>;

export type EvalTaskEnd =
  | Readonly<{ kind: "settled"; outcome: EvalTaskOutcome }>
  | Readonly<{
      kind: "deferred";
      retryAt: number;
      exhausted: EvalTaskOutcome;
    }>
  | Readonly<{ kind: "inactive" }>;

type EvalRunFixture = Readonly<{
  subject: EvalContent["subject"];
  scenario: EvalContent["scenarios"][number];
  flowLabel: FlowLabel;
}>;

export type EvalRunFixtureRequest = Readonly<{
  env: Env;
  execution: OrganisationExecutionScope;
  organisationId: OrganisationId;
  eval: Readonly<{ evalId: string; revision: number }>;
  scenarioId: string;
}>;

export type EvalRunFixtureRead =
  | Readonly<{ kind: "read"; fixture: EvalRunFixture }>
  | Readonly<{ kind: "missing"; fixture?: never }>
  | Readonly<{ kind: "unreadable"; fixture?: never }>;

type ReadEvalRunFixture = (
  input: EvalRunFixtureRequest,
) => Promise<EvalRunFixtureRead>;

type SettleEvalTask = (
  sql: SqlStorage,
  input: Readonly<{ runId: string; taskId: string }> & SettledEvalTask,
) => void;

type EvalRunTokensUsed = (sql: SqlStorage, runId: string) => number;

export type EvalTaskServices = Readonly<{
  readEvalRunFixture: ReadEvalRunFixture;
  createEvalTurnMemoryReader: CreateEvalTurnMemoryReader;
  settleEvalTask: SettleEvalTask;
  evalRunTokensUsed: EvalRunTokensUsed;
  runTokenBudget: number;
  taskTokenAllowance: number;
}>;
