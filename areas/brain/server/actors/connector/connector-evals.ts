import type { ConnectorModuleHost } from "@kiji-kinetics/conversation/actors/connector/channel-adapter";
import type { ConnectorIdentity } from "@kiji-kinetics/contracts";
import {
  admitEvalRun,
  cancelEvalRun,
  claimDueEvalTask,
  deferEvalRunPublication,
  deferEvalTask,
  EVAL_TASK_MAX_CLAIMS,
  findEvalRunCommand,
  markEvalRunPublished,
  readEvalRunProgress,
  readSettledEvalRun,
  settleEvalTask,
  EVAL_RUN_TOKEN_BUDGET,
  EVAL_TASK_TOKEN_ALLOWANCE,
  evalRunTokensUsed,
} from "../connector-eval";
import type {
  ClaimedEvalTask,
  EvalTaskEnd,
  EvalTaskServices,
} from "@kiji-kinetics/area-brain-contract/server/evals/eval-task";
import type { ConnectorEvalWork } from "@kiji-kinetics/area-brain-contract/server/evals/connector-eval-store";
import { publishEvalRunResult, readEvalRunFixture } from "../../evals/access";
import { createEvalTurnMemoryReader } from "../../memory/access";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isActorExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import { invalid } from "@kiji-kinetics/conversation/actors/connector/support";
import { type ConnectorResult } from "@kiji-kinetics/conversation/actors/connector/types";

const EVAL_TASK_SERVICES: EvalTaskServices = {
  readEvalRunFixture,
  createEvalTurnMemoryReader,
  settleEvalTask,
  evalRunTokensUsed,
  runTokenBudget: EVAL_RUN_TOKEN_BUDGET,
  taskTokenAllowance: EVAL_TASK_TOKEN_ALLOWANCE,
};

type ConnectorEmailIdentityRequest = {
  readonly identity: ConnectorIdentity;
  readonly now: number;
};

export type EvalAgent = Readonly<{
  evalAgentActive(): boolean;
  runEvalTask(
    scope: OrganisationExecutionScope,
    claim: ClaimedEvalTask,
    evals: EvalTaskServices,
    now: number,
  ): Promise<EvalTaskEnd>;
}>;

export class ConnectorEvals implements ConnectorEvalWork {
  constructor(
    private readonly host: ConnectorModuleHost,
    private readonly agent: EvalAgent,
  ) {}

  async startEvalRun(
    input: ConnectorEmailIdentityRequest &
      Readonly<{
        runId: string;
        caseId: string;
        commandId: string;
        requestDigest: string;
        eval: Readonly<{ evalId: string; revision: number }>;
        scenarioIds: readonly string[];
        routes: ClaimedEvalTask["run"]["routes"];
        configurations: ClaimedEvalTask["run"]["configurations"];
        startedByPersonId: string;
      }>,
  ): Promise<ConnectorResult<Readonly<{ runId: string; caseId: string }>>> {
    return this.host.trackExecution(
      this.admittedStartEvalRun.bind(this, input),
    );
  }

  private async admittedStartEvalRun(
    input: Parameters<ConnectorEvals["startEvalRun"]>[0],
  ): Promise<ConnectorResult<Readonly<{ runId: string; caseId: string }>>> {
    const scope = await this.host.admitExecution(input.identity);
    if (scope === null) return invalid("connector_placement_conflict");
    if (!this.agent.evalAgentActive()) return invalid("eval_unavailable");
    const admitted = this.host.ctx.storage.transactionSync(
      admitEvalRun.bind(null, this.host.ctx.storage.sql, {
        runId: input.runId,
        caseId: input.caseId,
        commandId: input.commandId,
        requestDigest: input.requestDigest,
        eval: input.eval,
        scenarioIds: input.scenarioIds,
        routes: input.routes,
        configurations: input.configurations,
        startedByPersonId: input.startedByPersonId,
        now: input.now,
      }),
    );
    if (admitted.kind === "command_conflict")
      return invalid("eval_command_conflict");
    if (admitted.kind === "capacity_exceeded")
      return invalid("eval_capacity_exceeded");
    await this.host.armAlarm();
    return {
      ok: true,
      value: { runId: admitted.run.runId, caseId: admitted.run.caseId },
    };
  }

  async readEvalRunCommand(
    input: ConnectorEmailIdentityRequest &
      Readonly<{ commandId: string; requestDigest: string }>,
  ): Promise<
    ConnectorResult<Readonly<{ runId: string; caseId: string }> | null>
  > {
    return this.host.trackExecution(
      this.admittedReadEvalRunCommand.bind(this, input),
    );
  }

  private async admittedReadEvalRunCommand(
    input: Parameters<ConnectorEvals["readEvalRunCommand"]>[0],
  ): Promise<
    ConnectorResult<Readonly<{ runId: string; caseId: string }> | null>
  > {
    const scope = await this.host.admitExecution(input.identity);
    if (scope === null) return invalid("connector_placement_conflict");
    const earlier = findEvalRunCommand(this.host.ctx.storage.sql, input);
    if (earlier === null) return { ok: true, value: null };
    if (earlier.kind === "command_conflict")
      return invalid("eval_command_conflict");
    return {
      ok: true,
      value: { runId: earlier.run.runId, caseId: earlier.run.caseId },
    };
  }

  async cancelEvalRun(
    input: ConnectorEmailIdentityRequest &
      Readonly<{ evalId: string; runId: string }>,
  ): Promise<
    ConnectorResult<Readonly<{ runId: string; caseId: string }> | null>
  > {
    return this.host.trackExecution(
      this.admittedCancelEvalRun.bind(this, input),
    );
  }

  private async admittedCancelEvalRun(
    input: Parameters<ConnectorEvals["cancelEvalRun"]>[0],
  ): Promise<
    ConnectorResult<Readonly<{ runId: string; caseId: string }> | null>
  > {
    const scope = await this.host.admitExecution(input.identity);
    if (scope === null) return invalid("connector_placement_conflict");
    const run = this.host.ctx.storage.transactionSync(() =>
      cancelEvalRun(this.host.ctx.storage.sql, {
        evalId: input.evalId,
        runId: input.runId,
        now: input.now,
      }),
    );
    if (run === null) return { ok: true, value: null };
    await this.host.armAlarm();
    return { ok: true, value: { runId: run.runId, caseId: run.caseId } };
  }

  async readEvalRunProgress(
    input: ConnectorEmailIdentityRequest & Readonly<{ evalId: string }>,
  ): Promise<ConnectorResult<ReturnType<typeof readEvalRunProgress>>> {
    return this.host.trackExecution(
      this.admittedReadEvalRunProgress.bind(this, input),
    );
  }

  private async admittedReadEvalRunProgress(
    input: Parameters<ConnectorEvals["readEvalRunProgress"]>[0],
  ): Promise<ConnectorResult<ReturnType<typeof readEvalRunProgress>>> {
    const scope = await this.host.admitExecution(input.identity);
    if (scope === null) return invalid("connector_placement_conflict");
    return {
      ok: true,
      value: readEvalRunProgress(this.host.ctx.storage.sql, input.evalId),
    };
  }

  async runDueEvalWork(scope: OrganisationExecutionScope): Promise<void> {
    const sql = this.host.ctx.storage.sql;
    for (let processed = 0; processed < 4; processed += 1) {
      if (!(await isActorExecutionActive(sql, scope))) return;
      const now = Date.now();
      const claim = this.host.ctx.storage.transactionSync(
        claimDueEvalTask.bind(null, sql, now),
      );
      if (claim === null) break;
      const end = await this.agent
        .runEvalTask(scope, claim, EVAL_TASK_SERVICES, now)
        .catch((): EvalTaskEnd => ({
          kind: "deferred",
          retryAt: now + 30_000,
          exhausted: { kind: "indeterminate", code: "eval_task_failed" },
        }));
      if (end.kind === "inactive") return;
      if (end.kind !== "deferred") continue;
      const key = { runId: claim.run.runId, taskId: claim.task.taskId };
      if (claim.attempt >= EVAL_TASK_MAX_CLAIMS) {
        this.host.ctx.storage.transactionSync(
          settleEvalTask.bind(null, sql, {
            ...key,
            result: {
              outcome: end.exhausted,
              execution: null,
              pins: null,
              totalTokens: null,
            },
            flowLabel: null,
          }),
        );
        traceWarn("connector.eval_task_claims_exhausted", {
          requestId: newRequestId(),
          reason: end.exhausted.kind,
        });
        continue;
      }
      this.host.ctx.storage.transactionSync(
        deferEvalTask.bind(null, sql, { ...key, availableAt: end.retryAt }),
      );
    }
    await this.publishSettledEvalRuns(scope);
  }

  private async publishSettledEvalRuns(
    scope: OrganisationExecutionScope,
  ): Promise<void> {
    const sql = this.host.ctx.storage.sql;
    for (let published = 0; published < 4; published += 1) {
      const now = Date.now();
      const settled = this.host.ctx.storage.transactionSync(
        readSettledEvalRun.bind(null, sql, now),
      );
      if (settled === null) return;
      const runId = settled.result.runId;
      const outcome = await publishEvalRunResult({
        env: this.host.env,
        execution: scope,
        organisationId: scope.organisationId,
        result: settled.result,
        flowLabels: settled.flowLabels,
      }).catch(() => "unavailable" as const);
      if (!(await isActorExecutionActive(sql, scope))) return;
      if (outcome === "unavailable") {
        this.host.ctx.storage.transactionSync(
          deferEvalRunPublication.bind(null, sql, {
            runId,
            publishAfter: now + 60_000,
          }),
        );
        continue;
      }
      if (outcome === "refused")
        traceWarn("connector.eval_run_result_refused", {
          requestId: newRequestId(),
          reason: "eval_run_result_refused",
        });
      this.host.ctx.storage.transactionSync(
        markEvalRunPublished.bind(null, sql, { runId, now }),
      );
    }
  }
}

export type ConnectorEvalsRpc = Pick<
  ConnectorEvals,
  | "startEvalRun"
  | "readEvalRunCommand"
  | "cancelEvalRun"
  | "readEvalRunProgress"
>;
