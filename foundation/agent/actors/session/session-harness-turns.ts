import type { SessionShared } from "./session-shared";
import type { SessionCheckpoints } from "./session-checkpoints";
import { readAcceptedCheckpointFinalization } from "../agent-session-finalization";
import {
  acceptedExecutionAuthority,
  organisationAccessOfOneRead,
} from "@kiji-kinetics/tenancy/organisation-access/access";
import { armAlarmBy } from "@kiji-kinetics/actor-runtime/actors/lifecycle/actor-alarm";
import {
  createSessionGoalExecution,
  findServedGoalCase,
  StartedGoalExecution,
  type GoalExecution,
} from "../session-goal-usage";
import { authorizeSessionTurnLease } from "../session-turn-access";
import {
  writeHarnessTurnContinuation,
  finishHarnessTurnContinuation,
} from "../agent-session-continuation";
import type {
  AgentSessionLifecycle,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Variant } from "@kiji-kinetics/type-utils";
import {
  parseSessionId,
  type RequestId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import {
  traceLog,
  traceWarn,
  withSpan,
} from "@kiji-kinetics/kernel/observability";
import { verifyWorkspaceRevisionReceipt } from "../../workspace-revision-store";
import type { Result } from "@kiji-kinetics/kernel/result";
import {
  SessionExecutionAdmission,
  requireSessionExecution,
  reusableWorkspaceReceiptCheck,
  type FencedWorkspaceReceiptCheck,
  admittedSessionModelRoute,
  admittedSessionToolHost,
} from "../session-execution-admission";
import { readCanonicalSessionForPersistence } from "../agent-session-canonical";
import {
  commitCancellationResolvedSession,
  commitCancellationStartedSession,
  readCaseSessionAssignment,
} from "../actor-journal/transactions";
import {
  commitStartedSession,
  readAcceptedSessionInput,
  readSessionTurnModelContext,
  restoreSessionTurnContext,
  type ActorTransitionCommitResult,
  type CancellationStartedSessionCommit,
  type CheckpointingStartedSessionCommit,
} from "../actor-journal";
import {
  preflightHarnessTurnLease,
  readHarnessHistory,
  readHarnessHistoryUsage,
  hasUnpublishedHarnessCheckpoint,
  type HarnessCheckpointCommit,
} from "../agent-session-harness-authority";
import {
  readCheckpointPayloadForRestore,
  prepareHarnessCheckpoint,
  validateCheckpointBudgetBinding,
  type CanonicalHarnessCheckpointInput,
} from "../agent-session-harness-checkpoint";
import { ActiveAttachmentPreparationControl } from "../message-attachment-preparation";
import {
  createCatalogHarnessToolHost,
  withSettledToolArguments,
} from "../embedded-harness-tool-host";
import { piToolRules } from "../pi-tool-replay";
import { toolActivityRecorder } from "../../data/tool-activity";
import type {
  EmbeddedHarnessAdapter,
  EmbeddedHarnessUserInput,
} from "../embedded-harness";
import {
  selectEmbeddedHarnessAdapterForModelRoute,
  type EmbeddedHarnessAdapterError,
} from "../embedded-harness-adapter";
import type { CanonicalEmbeddedHarnessInput } from "../canonical-embedded-harness-input";
import {
  buildTextTurnCancellationResolvedCommit,
  buildTextTurnCancellationStartedCommit,
  buildTextTurnCheckpointingCommit,
  type CanonicalTextTurnCompletionIdentity,
} from "../agent-session-text-turn";
import { parseStoredAttachmentList } from "../../messages/stored-attachment";
import type { InheritedChatHistory } from "../../chat/fork-history";
import {
  readSessionBudgetAccount,
  reserveRunBudget,
  RUN_TIME_STOP_GRACE_MS,
  runToolCallsLeft,
  canonicalRunBudgetIdentity,
  sessionBudgetAccountDigest,
  settleControlledRunCancellation,
} from "../agent-session-budget";
import {
  authorizeCapabilityUse,
  authorizeCapabilityUseWithAuthority,
  type CapabilityAuthorizationRequest,
  CONTEXT_CASE_READ_CAPABILITY,
  type CurrentEffectiveGrantAuthority,
} from "@kiji-kinetics/authority/authorization/access-grants/turn-authority";
import type { ModelRoute } from "@kiji-kinetics/contracts";
import { failSessionTurnStream } from "../agent-session-turn-stream";
import {
  buildCanonicalTextTurnStart,
  withNextRuntimeGeneration,
} from "../agent-session-turn-start";
import { sinkRefusalAsksPerson } from "@kiji-kinetics/authority/policy/index";
import {
  prepareSessionInformationFlow,
  readSessionInformationFlow,
  readSessionTurnFlowBinding as readPersistedSessionTurnFlowBinding,
} from "../agent-session-information-flow";
import { sha256Hex } from "@kiji-kinetics/std";
import {
  materializeAcceptedAttachment,
  materializeEmbeddedHarnessUserInput,
  readSessionTurnAttachments,
  validateAcceptedTurnContext,
} from "./attachments";
import {
  authorizeCanonicalRunSources,
  claimCanonicalRunCapability,
} from "./capability-claims";
import {
  canonicalEmbeddedHarnessRuntimeSource,
  canonicalTextTurnWorkspaceReceipt,
  fenceWithoutReceiptCheck,
  ignoreGoalClose,
  ignoreUnusedForkHistory,
  ignoreUnusedSideCaseOrigin,
  ignoreUnusedStartFence,
  materializeEmbeddedHarnessSource,
  resolveCanonicalEmbeddedHarnessCheckpointBinding,
  resolveTurnAuthority,
  sideCaseHarnessInstructions,
  textTurnHarnessCheckpointInput,
  turnToolSelection,
} from "./harness-source";
import { projectWorkingHistory, requirePiHarnessLease } from "./model-context";
import { workOfAuthority } from "../../models/platform-model-use";
import { createEmbeddedHarnessModelRouteLease } from "./model-route";
import {
  acceptCanonicalRunModelUsage,
  combinedHarnessUsage,
  failCanonicalRunBudget,
  traceHarnessHistoryBudgetWarning,
  reconcileCanonicalRunBudgetDeadline,
  reconcileSleepingSessionRunBudget,
  settleCanonicalRunBudget,
} from "./run-budget";
import {
  type CanonicalTextTurnInput,
  destroyWorkspaceExecutor,
  failFrozenCanonicalPreparation,
} from "./support";
import {
  measureSessionHarnessPreparation,
  traceSessionHarnessPreparation,
  traceSessionTurnCompletion,
  traceTurnCompletionRefused,
} from "./traces";
import {
  commitCheckpointAndAlarm,
  completeEmbeddedHarnessTurnWithinBudget,
  embeddedHarnessFailureDetail,
} from "./turn-completion";
import type {
  CanonicalEmbeddedHarnessCancellationError,
  CanonicalEmbeddedHarnessInputError,
  CanonicalEmbeddedHarnessRunError,
  CanonicalEmbeddedHarnessRuntimeSource,
  CanonicalEmbeddedHarnessTextTurnError,
  CanonicalEmbeddedHarnessTextTurnResult,
  CanonicalEmbeddedHarnessTurnResult,
  CanonicalHarnessCheckpointCommitError,
} from "./types";
import type {
  SessionToolWiring,
  ToolTurnContext,
  TurnPageContext,
  TurnPageState,
} from "./tool-wiring";

export class SessionHarnessTurns {
  constructor(
    private readonly shared: SessionShared,
    private readonly checkpoints: SessionCheckpoints,
  ) {}

  selectEmbeddedHarnessAdapter(
    modelRoute: ModelRoute,
  ): Result<EmbeddedHarnessAdapter, EmbeddedHarnessAdapterError> {
    return selectEmbeddedHarnessAdapterForModelRoute(modelRoute);
  }

  async cancelCanonicalEmbeddedHarnessTurn(
    input: CancellationStartedSessionCommit,
  ): Promise<
    Result<
      ActorTransitionCommitResult,
      CanonicalEmbeddedHarnessCancellationError
    >
  > {
    const committed = commitCancellationStartedSession(
      this.shared.ctx.storage,
      input,
    );
    if (!committed.ok) return committed;
    const preparation = this.shared.activeMessagePreparation;
    if (
      input.harnessLease !== undefined &&
      preparation !== null &&
      preparation.leaseId === input.harnessLease.leaseId
    ) {
      await preparation.cancel();
      const budget = this.shared.ctx.storage.transactionSync(
        settleControlledRunCancellation.bind(
          null,
          this.shared.ctx.storage.sql,
          {
            ...canonicalRunBudgetIdentity(input.harnessLease),
            now: Date.now(),
          },
        ),
      );
      if (!budget.ok) return budget;
    }
    const active = this.shared.activeEmbeddedHarnessTurn;
    if (
      input.harnessLease !== undefined &&
      active !== null &&
      active.leaseId === input.harnessLease.leaseId
    ) {
      const cancelled = await active.turn.cancel();
      if (!cancelled.ok) return cancelled;
    }
    const current = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.event.organisationId,
    );
    if (!current.ok || current.value.lifecycle.kind !== "cancelling") {
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "lifecycle_not_cancelling",
        },
      };
    }
    const resolved = buildTextTurnCancellationResolvedCommit({
      current: current.value.lifecycle,
      cancellation: {
        cancellationId: input.commandId,
        correlationId: input.event.correlationId,
        acceptedAt: input.event.acceptedAt,
      },
    });
    if (!resolved.ok) return resolved;
    const ended = commitCancellationResolvedSession(
      this.shared.ctx.storage,
      resolved.value,
    );
    if (ended.ok) await this.shared.releaseEndedExecutions();
    return ended;
  }

  async commitCanonicalHarnessCheckpoint(
    input: CanonicalHarnessCheckpointInput,
    transition: CheckpointingStartedSessionCommit,
  ): Promise<
    Result<HarnessCheckpointCommit, CanonicalHarnessCheckpointCommitError>
  > {
    const account = readSessionBudgetAccount(this.shared.ctx.storage.sql, {
      organisationId: input.session.organisationId,
      sessionId: input.session.sessionId,
    });
    if (!account.ok) return account;
    if (
      account.value.kind !== "open" ||
      account.value.reservation.kind !== "none"
    ) {
      return account.value.kind === "exhausted"
        ? {
            ok: false,
            error: {
              code: "budget_exhausted",
              exhaustion: account.value.exhaustion,
            },
          }
        : { ok: false, error: { code: "budget_reservation_conflict" } };
    }
    const binding = await validateCheckpointBudgetBinding({
      checkpoint: input,
      account: account.value,
    });
    if (!binding.ok) return binding;
    const prepared = await prepareHarnessCheckpoint({
      storage: this.shared.ctx.storage,
      checkpoint: input,
      now: Date.now,
    });
    if (!prepared.ok) return prepared;
    return this.shared.ctx.storage.transaction(
      commitCheckpointAndAlarm.bind(
        null,
        this.shared.ctx.storage,
        prepared.value,
        transition,
      ),
    );
  }

  async readCanonicalEmbeddedHarnessInput(input: {
    execution: SessionExecutionAdmission;
    requestingOrganisationId: OrganisationId;
    lease: HarnessTurnLease;
    turnPrompt: string;
    resolvedAuthority: Promise<
      Result<CurrentEffectiveGrantAuthority, unknown>
    > | null;
  }): Promise<
    Result<CanonicalEmbeddedHarnessInput, CanonicalEmbeddedHarnessInputError>
  > {
    const execution = input.execution;
    if (execution.scope.organisationId !== input.requestingOrganisationId)
      return { ok: false, error: { code: "invalid_persisted_state" } };
    if (
      !(await authorizeSessionTurnLease(
        this.shared.env.DB,
        execution.scope.database,
        input.requestingOrganisationId,
        input.lease,
        organisationAccessOfOneRead(execution.scope.accountAccess),
      ))
    )
      return { ok: false, error: { code: "invalid_persisted_state" } };
    const startedAt = Date.now();
    const initial = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.requestingOrganisationId,
    );
    if (!initial.ok) return initial;
    if (initial.value.lifecycle.kind !== "processing") {
      return { ok: false, error: { code: "invalid_persisted_state" } };
    }
    const authorized = preflightHarnessTurnLease(
      this.shared.ctx.storage,
      input.lease,
      startedAt,
    );
    if (!authorized.ok) return authorized;
    const turn = initial.value.lifecycle.state.activeTurn.state.identity;
    const accepted = readAcceptedSessionInput(this.shared.ctx.storage.sql, {
      organisationId: initial.value.lifecycle.state.identity.organisationId,
      sessionId: initial.value.lifecycle.state.identity.sessionId,
      streamId: initial.value.lifecycle.state.identity.streamId,
      turnId: turn.turnId,
      inputId: turn.inputId,
    });
    if (!accepted.ok) return accepted;
    if (accepted.value.kind !== "case") {
      return {
        ok: false,
        error: { code: "embedded_harness_input_identity_invalid" },
      };
    }
    const assignment = readCaseSessionAssignment(this.shared.ctx.storage.sql);
    const workspaceRevision =
      initial.value.lifecycle.state.resumePoint.kind === "new"
        ? initial.value.lifecycle.state.resumePoint.workspaceRevisionReceipt
            .revision
        : initial.value.lifecycle.state.resumePoint.checkpoint
            .workspaceRevisionReceipt.revision;
    const digest = await sha256Hex(input.turnPrompt);
    if (
      assignment === null ||
      assignment.caseId !== accepted.value.caseId ||
      assignment.assignmentId !== accepted.value.assignmentId ||
      assignment.caseRevision !== accepted.value.caseRevision ||
      assignment.sessionId !==
        initial.value.lifecycle.state.identity.sessionId ||
      accepted.value.contentDigest !== digest ||
      accepted.value.workspaceRevision !== workspaceRevision
    ) {
      return { ok: false, error: { code: "invalid_persisted_state" } };
    }
    const context = await readSessionTurnModelContext(
      this.shared.ctx.storage.sql,
      {
        turnId: turn.turnId,
        organisationId: initial.value.lifecycle.state.identity.organisationId,
        sessionId: initial.value.lifecycle.state.identity.sessionId,
      },
    );
    if (!context.ok) {
      return context;
    }
    const validContext = await validateAcceptedTurnContext({
      acceptedInput: accepted.value,
      assignment,
      lease: input.lease,
      context: context.value,
    });
    if (!validContext) {
      return { ok: false, error: { code: "invalid_persisted_state" } };
    }
    const informationFlow = await readSessionInformationFlow(
      this.shared.ctx.storage.sql,
      {
        organisationId: initial.value.lifecycle.state.identity.organisationId,
        sessionId: initial.value.lifecycle.state.identity.sessionId,
      },
    );
    if (
      !informationFlow.ok ||
      informationFlow.value === null ||
      informationFlow.value.context.authorityPartitionDigest !==
        input.lease.authorityPartitionDigest
    ) {
      return { ok: false, error: { code: "invalid_persisted_state" } };
    }
    const contextRead: CapabilityAuthorizationRequest = {
      capabilities: [
        {
          kind: "platform_capability",
          capabilityId: CONTEXT_CASE_READ_CAPABILITY,
          capabilityVersion: 1,
        },
      ],
    };
    const resolvedAuthority = await input.resolvedAuthority;
    if (resolvedAuthority !== null && !resolvedAuthority.ok)
      return { ok: false, error: { code: "invalid_persisted_state" } };
    const liveContextAuthority =
      resolvedAuthority === null
        ? await authorizeCapabilityUse({
            db: execution.scope.database,
            accountAccess: execution.scope.accountAccess,
            userAuthority: acceptedExecutionAuthority(
              input.lease.session.sessionId,
              input.lease.turn.turnId,
            ),
            action: "execute",
            organisationId: input.requestingOrganisationId,
            authority: input.lease.requestAuthority,
            authorityPartition: assignment.authorityPartition,
            request: contextRead,
          })
        : authorizeCapabilityUseWithAuthority(
            resolvedAuthority.value,
            contextRead,
          );
    if (
      !liveContextAuthority.ok &&
      !(
        liveContextAuthority.error.code === "capability_not_granted" &&
        input.lease.requestAuthority.kind === "control" &&
        (await this.shared
          .sessionTools()
          .conversation.ownsPrivateChatTurn(
            execution.scope.database,
            input.requestingOrganisationId,
            String(input.lease.session.sessionId),
            String(turn.turnId),
            input.lease.requestAuthority.userId,
          ))
      )
    ) {
      return { ok: false, error: { code: "invalid_persisted_state" } };
    }
    const attachments = readSessionTurnAttachments(
      this.shared.ctx.storage.sql,
      {
        turnId: turn.turnId,
        organisationId: initial.value.lifecycle.state.identity.organisationId,
        sessionId: initial.value.lifecycle.state.identity.sessionId,
      },
    );
    if (attachments === null)
      return { ok: false, error: { code: "invalid_persisted_state" } };
    return {
      ok: true,
      value: {
        turnId: turn.turnId,
        inputId: turn.inputId,
        instruction: input.turnPrompt,
        attachments: attachments.attachments,
        links: attachments.links,
        acceptedInput: accepted.value,
        contextBundle: context.value.bundle,
        contextBundleDigest: context.value.bundleDigest,
        modelContext: context.value.modelContext,
        projectContext: context.value.projectContext,
      },
    };
  }

  private async runCanonicalEmbeddedHarnessTurn(input: {
    execution: SessionExecutionAdmission;
    acceptedAuthority: CurrentEffectiveGrantAuthority | null;
    inheritedHistory: ReturnType<
      SessionToolWiring["conversation"]["readInheritedHistory"]
    > | null;
    goalExecution: StartedGoalExecution | null;
    requestingOrganisationId: OrganisationId;
    requestId: RequestId;
    runtime: CanonicalEmbeddedHarnessRuntimeSource;
    lease: HarnessTurnLease;
    harnessInstructions: string;
    thinkingLevel?: import("../embedded-harness").EmbeddedHarnessThinkingLevel;
    turnPrompt: string;
    browserContext: TurnPageContext;
    surfaceContext: TurnPageState;
  }): Promise<
    Result<CanonicalEmbeddedHarnessTurnResult, CanonicalEmbeddedHarnessRunError>
  > {
    let phaseStartedAt = Date.now();
    const session = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.requestingOrganisationId,
    );
    traceSessionHarnessPreparation(
      input,
      input.lease.turn.turnId,
      "harness_session",
      phaseStartedAt,
    );
    if (!session.ok) return session;
    if (session.value.lifecycle.kind !== "processing") {
      return {
        ok: false,
        error: { code: "embedded_harness_model_authority_unavailable" },
      };
    }
    const modelRoute = session.value.lifecycle.state.contract.modelRoute;
    const selected = this.selectEmbeddedHarnessAdapter(modelRoute);
    if (!selected.ok) {
      return {
        ok: false,
        error: { code: "embedded_harness_model_authority_unavailable" },
      };
    }
    const adapter = selected.value;
    const assignment = readCaseSessionAssignment(this.shared.ctx.storage.sql);
    if (assignment === null || input.inheritedHistory === null) {
      return {
        ok: false,
        error: { code: "embedded_harness_input_identity_invalid" },
      };
    }
    const conversation = this.shared.sessionTools().conversation;
    const sideCaseRead = conversation.readSideCase(
      input.execution.scope,
      String(assignment.caseId),
    );
    void sideCaseRead.catch(ignoreUnusedSideCaseOrigin);
    const inherited = await input.inheritedHistory;
    const inheritedHistory = inherited.history;
    if (inheritedHistory.entries.length > 0) {
      if (input.lease.requestAuthority.kind !== "control")
        throw new Error("chat_fork_history_forbidden");
      await conversation.authorizeInheritedHistoryAccess(
        input.execution.scope,
        inherited,
        input.lease.requestAuthority,
      );
    }
    await conversation.admitForkInformationFlow(
      input.execution.scope.database,
      input.execution.scope.accountAccess,
      this.shared.ctx.storage,
      input.lease,
      inheritedHistory,
      requireSessionExecution.bind(null, input.execution, input.lease),
    );
    const sideCase = await sideCaseRead;
    if (sideCase !== null)
      await sideCase.admit({
        scope: input.execution.scope,
        storage: this.shared.ctx.storage,
        lease: input.lease,
        authorizeCommit: requireSessionExecution.bind(
          null,
          input.execution,
          input.lease,
        ),
        env: this.shared.env,
      });
    const currentFlow = await readPersistedSessionTurnFlowBinding(
      this.shared.ctx.storage.sql,
      {
        organisationId: input.requestingOrganisationId,
        sessionId: input.lease.session.sessionId,
        turnId: input.lease.turn.turnId,
      },
    );
    if (
      !currentFlow.ok ||
      currentFlow.value === null ||
      currentFlow.value.authorityPartitionDigest !==
        input.lease.authorityPartitionDigest
    ) {
      return {
        ok: false,
        error: { code: "embedded_harness_information_flow_unavailable" },
      };
    }
    if (input.lease.requestAuthority.kind === "control") {
      const admission = await conversation.decideFlowDelivery(
        input.execution.scope.database,
        input.execution.scope.accountAccess,
        currentFlow.value.binding,
        input.lease.requestAuthority,
      );
      if (admission.kind !== "allow") {
        return {
          ok: false,
          error: { code: "embedded_harness_information_flow_unavailable" },
        };
      }
    }
    const harnessInstructions = sideCaseHarnessInstructions(
      inheritedHistoryInstructions(input.harnessInstructions, inherited),
      sideCase,
    );
    const parsedSessionId = parseSessionId(
      session.value.lifecycle.state.identity.sessionId,
    );
    if (!parsedSessionId.ok) {
      return {
        ok: false,
        error: { code: "embedded_harness_input_identity_invalid" },
      };
    }
    const sessionId = parsedSessionId.value;
    const authorityRead = measureSessionHarnessPreparation(
      input,
      "harness_turn_authority",
      async () =>
        input.acceptedAuthority === null
          ? resolveTurnAuthority({
              scope: input.execution.scope,
              organisationId: input.requestingOrganisationId,
              authority: input.lease.requestAuthority,
              userAuthority: acceptedExecutionAuthority(
                input.lease.session.sessionId,
                input.lease.turn.turnId,
              ),
              assignment,
            })
          : {
              ok: true as const,
              value: input.acceptedAuthority,
            },
    );
    const [
      canonicalInput,
      acceptedAuthority,
      resolvedModelRouteLease,
      servedCase,
    ] = await Promise.all([
      measureSessionHarnessPreparation(input, "harness_input", () =>
        this.readCanonicalEmbeddedHarnessInput({
          execution: input.execution,
          requestingOrganisationId: input.requestingOrganisationId,
          lease: input.lease,
          turnPrompt: input.turnPrompt,
          resolvedAuthority: authorityRead,
        }),
      ),
      authorityRead,
      measureSessionHarnessPreparation(input, "harness_model_route", () =>
        createEmbeddedHarnessModelRouteLease({
          env: this.shared.env,
          scope: input.execution.scope,
          sessionId,
          modelRoute,
          source: {
            turnId: input.lease.turn.turnId,
            caseId: String(assignment.caseId),
            authority: input.lease.requestAuthority,
            work: workOfAuthority(input.lease.requestAuthority),
          },
        }),
      ),
      input.goalExecution === null
        ? findServedGoalCase(this.shared.env, input.execution.scope, assignment)
        : null,
    ]);
    if (!canonicalInput.ok) return canonicalInput;
    if (!acceptedAuthority.ok) return acceptedAuthority;
    if (
      this.shared.activeMessagePreparation !== null ||
      this.shared.activeEmbeddedHarnessTurn !== null
    ) {
      return {
        ok: false,
        error: { code: "embedded_harness_model_authority_unavailable" },
      };
    }
    const messagePreparation = new ActiveAttachmentPreparationControl(
      input.lease.leaseId,
      destroyWorkspaceExecutor.bind(null, this.shared.env),
    );
    this.shared.activeMessagePreparation = messagePreparation;
    let harnessInput: Awaited<
      ReturnType<typeof materializeEmbeddedHarnessUserInput>
    >;
    const inheritedAttachments: Record<
      string,
      readonly EmbeddedHarnessUserInput[]
    > = {};
    phaseStartedAt = Date.now();
    try {
      for (const entry of inheritedHistory.entries) {
        if (entry.kind !== "user_input") continue;
        for (const content of entry.content) {
          if (
            content.kind !== "attachment" ||
            inheritedAttachments[content.attachment.id] !== undefined
          )
            continue;
          const prepared = await materializeAcceptedAttachment({
            execution: input.execution,
            env: this.shared.env,
            archive: this.shared.env.ARCHIVE,
            storage: this.shared.ctx.storage,
            lease: input.lease,
            organisationId: input.requestingOrganisationId,
            attachment: content.attachment,
            executionControl: messagePreparation,
          });
          if (!prepared.ok) return prepared;
          inheritedAttachments[content.attachment.id] = prepared.value.inputs;
        }
      }
      harnessInput = await materializeEmbeddedHarnessUserInput({
        execution: input.execution,
        archive: this.shared.env.ARCHIVE,
        env: this.shared.env,
        storage: this.shared.ctx.storage,
        lease: input.lease,
        organisationId: input.requestingOrganisationId,
        input: canonicalInput.value,
        executionControl: messagePreparation,
      });
    } finally {
      messagePreparation.settle();
      if (this.shared.activeMessagePreparation === messagePreparation) {
        this.shared.activeMessagePreparation = null;
      }
    }
    traceSessionHarnessPreparation(
      input,
      input.lease.turn.turnId,
      "harness_user_input",
      phaseStartedAt,
    );
    if (!harnessInput.ok) return harnessInput;
    phaseStartedAt = Date.now();
    const turnTools = await turnToolSelection(
      this.shared.sessionTools().mayRequestPermission,
      {
        db: input.execution.scope.database,
        organisationId: String(input.execution.scope.organisationId),
        authority: input.lease.requestAuthority,
        sessionId: String(input.lease.session.sessionId),
        turnId: String(input.lease.turn.turnId),
      },
    );
    const binding = await resolveCanonicalEmbeddedHarnessCheckpointBinding({
      registry: this.shared.sessionTools().registry,
      state: session.value.lifecycle,
      runtime: input.runtime,
      harnessInstructions,
      assignment,
      bakerySurfaceCommands: this.shared
        .sessionTools()
        .pageEffects.authorizedCommands(input.lease.requestAuthority),
      turnTools,
    });
    traceSessionHarnessPreparation(
      input,
      input.lease.turn.turnId,
      "harness_checkpoint_binding",
      phaseStartedAt,
    );
    if (!binding.ok) return binding;
    const budgetIdentity = canonicalRunBudgetIdentity(input.lease);
    const budgetAccount = readSessionBudgetAccount(
      this.shared.ctx.storage.sql,
      budgetIdentity,
    );
    if (!budgetAccount.ok) return budgetAccount;
    if (
      budgetAccount.value.kind !== "open" ||
      budgetAccount.value.reservation.kind !== "active"
    ) {
      return budgetAccount.value.kind === "exhausted"
        ? {
            ok: false,
            error: {
              code: "budget_exhausted",
              exhaustion: budgetAccount.value.exhaustion,
            },
          }
        : { ok: false, error: { code: "budget_reservation_conflict" } };
    }
    phaseStartedAt = Date.now();
    const toolTurn: ToolTurnContext = {
      env: this.shared.env,
      storage: this.shared.ctx.storage,
      execution: input.execution,
      lease: input.lease,
      assignment,
      requestId: input.requestId,
      organisationId: input.requestingOrganisationId,
      sessionId: session.value.lifecycle.state.identity.sessionId,
      turnPrompt: input.turnPrompt,
      browserContext: input.browserContext,
      effectiveGrantSet: acceptedAuthority.value.effectiveGrantSet,
      attachments: canonicalInput.value.attachments,
    };
    const tools = this.shared.sessionTools();
    const toolArguments = tools.argumentObserver(toolTurn);
    const toolHostPreparation = measureSessionHarnessPreparation(
      input,
      "harness_tool_host",
      () =>
        createCatalogHarnessToolHost({
          env: this.shared.env,
          storage: this.shared.ctx.storage,
          organisationId: input.requestingOrganisationId,
          lease: input.lease,
          expectedCatalogDigest: binding.value.binding.toolCatalogDigest,
          capabilityKeys: assignment.authorityPartition.capabilityKeys,
          bakerySurfaceCommands: this.shared
            .sessionTools()
            .pageEffects.authorizedCommands(input.lease.requestAuthority),
          turnTools,
          registry: tools.registry,
          services: {
            ...tools.areaServices(toolTurn),
            ...tools.ownServices(toolTurn, {
              persistence: this.shared.persistence,
              wiring: tools,
              attachments: canonicalInput.value.attachments,
              links: canonicalInput.value.links,
            }),
          },
          settleEffect: tools.settleEffect.bind(null, {
            env: this.shared.env,
            storage: this.shared.ctx.storage,
            execution: input.execution,
            lease: input.lease,
          }),
          recordAction: toolActivityRecorder({
            scope: input.execution.scope,
            caseId: String(assignment.caseId),
            sessionId: String(input.lease.session.sessionId),
            turnId: String(input.lease.turn.turnId),
            authority: input.lease.requestAuthority,
          }),
          requestPermission: tools.requestPermission.bind(null, {
            env: this.shared.env,
            execution: input.execution,
            lease: input.lease,
            caseId: String(assignment.caseId),
          }),
          claimCapability: claimCanonicalRunCapability.bind(
            null,
            this.shared.ctx.storage,
            input.execution,
            budgetIdentity,
            input.lease,
          ),
          authorizeSources: authorizeCanonicalRunSources.bind(
            null,
            this.shared.ctx.storage,
            input.execution,
            budgetIdentity,
            input.lease,
          ),
        }),
      phaseStartedAt,
    );
    const sourcePreparation = measureSessionHarnessPreparation(
      input,
      "harness_history_restore",
      () =>
        materializeEmbeddedHarnessSource({
          backendId: adapter.manifest.backendId,
          source: binding.value.runtime,
          sessionId,
          requestingOrganisationId: input.requestingOrganisationId,
          acceptedInput: canonicalInput.value.acceptedInput,
          turn: input.lease.turn,
          restoreCheckpoint:
            this.checkpoints.restoreCanonicalHarnessCheckpointForRun.bind(
              this.checkpoints,
              input.lease,
            ),
          readHistory: readHarnessHistory.bind(
            null,
            this.shared.ctx.storage.sql,
          ),
          readUsage: readHarnessHistoryUsage.bind(
            null,
            this.shared.ctx.storage.sql,
          ),
        }),
    );
    const [toolHost, source] = await Promise.all([
      toolHostPreparation,
      sourcePreparation,
    ]);
    if (!toolHost.ok) return toolHost;
    if (!source.ok) return source;
    if (!resolvedModelRouteLease.ok) return resolvedModelRouteLease;
    const modelRouteLease = admittedSessionModelRoute(
      { kind: "canonical", admission: input.execution, lease: input.lease },
      resolvedModelRouteLease.value,
    );
    const promptEncoder = new TextEncoder();
    traceLog("session.harness_prompt_metrics", {
      requestId: input.requestId,
      organisation_id: input.requestingOrganisationId,
      turn_id: input.lease.turn.turnId,
      backend: adapter.manifest.backendId,
      source_kind: source.value.kind,
      instructions_bytes: promptEncoder.encode(input.harnessInstructions)
        .byteLength,
      user_input_bytes: promptEncoder.encode(JSON.stringify(harnessInput.value))
        .byteLength,
      tool_catalog_bytes: promptEncoder.encode(
        JSON.stringify(toolHost.value.definitions),
      ).byteLength,
      tool_count: toolHost.value.definitions.length,
    });
    phaseStartedAt = Date.now();
    let goalExecution: GoalExecution;
    if (input.goalExecution === null) {
      try {
        goalExecution = await createSessionGoalExecution(
          {
            env: this.shared.env,
            storage: this.shared.ctx.storage,
            liveRuns: this.shared.liveGoalRuns,
          },
          input.lease,
          assignment,
          input.requestId,
          servedCase,
        );
      } catch (error) {
        return {
          ok: false,
          error: {
            code: "embedded_harness_runtime_unavailable",
            detail:
              error instanceof Error
                ? error.message
                : "goal_admission_unavailable",
          },
        };
      }
    } else {
      const bound = await input.goalExecution.bound;
      if (!bound.ok) {
        return {
          ok: false,
          error: {
            code: "embedded_harness_runtime_unavailable",
            detail: bound.error,
          },
        };
      }
      goalExecution = {
        control: bound.value.control,
        close: input.goalExecution.close.bind(input.goalExecution),
      };
    }
    let goalClosing: Promise<void> | null = null;
    try {
      const runtime = adapter.construct({
        persistence: {
          kind: "actor",
          storage: this.shared.ctx.storage,
          preflight: requirePiHarnessLease.bind(
            null,
            this.shared.ctx.storage,
            input.lease,
          ),
        },
        goalModelCalls: goalExecution.control,
        source: source.value,
        inheritedHistory: projectWorkingHistory(
          inheritedHistory.entries,
          input.lease.turn.turnId,
        ),
        inheritedAttachments,
        sessionId,
        acceptedInput: canonicalInput.value.acceptedInput,
        model: modelRoute.model,
        modelTokenAllowance:
          budgetAccount.value.reservation.reservation.allowance.tokens -
          (input.runtime.kind === "resume_turn"
            ? input.runtime.priorUsage.totalTokens
            : 0),
        toolCallsLeft: runToolCallsLeft.bind(
          null,
          this.shared.ctx.storage.sql,
          budgetIdentity,
        ),
        harnessInstructions,
        thinkingLevel: input.thinkingLevel,
        modelRouteLease,
        checkpointBinding: {
          ...binding.value.binding,
          cursor:
            binding.value.runtime.kind === "restore"
              ? binding.value.runtime.checkpoint.cursor
              : binding.value.runtime.kind === "resume_turn"
                ? binding.value.runtime.cursor
                : null,
        },
        toolHost: admittedSessionToolHost(
          { kind: "canonical", admission: input.execution, lease: input.lease },
          withSettledToolArguments(toolHost.value, toolArguments),
        ),
        toolRules: piToolRules.bind(null, tools.registry),
        toolArguments,
        eventSink: this.shared,
        historySink: this.shared,
        turnLease: input.lease,
        now: Date.now,
      });
      traceSessionHarnessPreparation(
        input,
        input.lease.turn.turnId,
        "harness_runtime",
        phaseStartedAt,
      );
      if (!runtime.ok) return runtime;

      try {
        const authorized = preflightHarnessTurnLease(
          this.shared.ctx.storage,
          input.lease,
          Date.now(),
        );
        if (!authorized.ok) return authorized;
        if (!(await input.execution.isTurnActive(input.lease)))
          return {
            ok: false,
            error: { code: "embedded_harness_model_authority_unavailable" },
          };
        if (this.shared.activeEmbeddedHarnessTurn !== null) {
          return {
            ok: false,
            error: { code: "embedded_harness_model_authority_unavailable" },
          };
        }
        if (
          Date.now() >= budgetAccount.value.reservation.reservation.deadlineAt
        ) {
          return { ok: false, error: { code: "budget_reservation_conflict" } };
        }
        const starting = runtime.value.startTurn(harnessInput.value);
        const started = await starting.completion;
        if (!started.ok) return started;
        this.shared.activeEmbeddedHarnessTurn = {
          leaseId: input.lease.leaseId,
          lease: input.lease,
          acceptedInput: canonicalInput.value.acceptedInput,
          execution: input.execution,
          turn: started.value,
        };
        if (!(await input.execution.isTurnActive(input.lease))) {
          await started.value.cancel();
          return {
            ok: false,
            error: { code: "embedded_harness_model_authority_unavailable" },
          };
        }
        const completion = await completeEmbeddedHarnessTurnWithinBudget(
          started.value,
          Math.max(
            0,
            budgetAccount.value.reservation.reservation.deadlineAt - Date.now(),
          ),
        );
        if (completion.kind === "deadline_exceeded") {
          const cancelled = completion.cancellation;
          if (!cancelled.ok) return cancelled;
          const exhausted = reconcileCanonicalRunBudgetDeadline(
            this.shared.ctx.storage,
            Math.max(
              Date.now(),
              budgetAccount.value.reservation.reservation.deadlineAt +
                RUN_TIME_STOP_GRACE_MS,
            ),
          );
          if (!exhausted.ok) return exhausted;
          return exhausted.value.kind === "exhausted"
            ? {
                ok: false,
                error: {
                  code: "budget_exhausted",
                  exhaustion: exhausted.value.exhaustion,
                },
              }
            : { ok: false, error: { code: "budget_deadline_not_elapsed" } };
        }
        const completed = completion.value;
        if (!completed.ok) return completed;
        phaseStartedAt = Date.now();
        goalClosing = goalExecution.close();
        void goalClosing.catch(ignoreGoalClose);
        const stillActive = await input.execution.isTurnActive(input.lease);
        traceSessionTurnCompletion(
          input,
          input.lease.turn.turnId,
          "turn_authority",
          phaseStartedAt,
        );
        if (!stillActive)
          return {
            ok: false,
            error: { code: "embedded_harness_model_authority_unavailable" },
          };
        return {
          ok: true,
          value: {
            ...completed.value,
            modelUsage:
              input.runtime.kind === "resume_turn"
                ? combinedHarnessUsage(
                    input.runtime.priorUsage,
                    completed.value.modelUsage,
                  )
                : completed.value.modelUsage,
            binding: binding.value.binding,
            manifest: adapter.manifest,
          },
        };
      } finally {
        if (
          this.shared.activeEmbeddedHarnessTurn?.leaseId === input.lease.leaseId
        ) {
          this.shared.activeEmbeddedHarnessTurn = null;
        }
        phaseStartedAt = Date.now();
        await runtime.value.close();
        await this.shared.journalPlacedSteeringInputs(input, sessionId);
        traceHarnessHistoryBudgetWarning({
          sql: this.shared.ctx.storage.sql,
          sessionId,
          turnId: input.lease.turn.turnId,
        });
        traceSessionTurnCompletion(
          input,
          input.lease.turn.turnId,
          "runtime_close",
          phaseStartedAt,
        );
      }
    } finally {
      phaseStartedAt = Date.now();
      goalClosing ??= goalExecution.close();
      if (input.goalExecution === null) {
        await goalClosing;
        traceSessionTurnCompletion(
          input,
          input.lease.turn.turnId,
          "goal_close",
          phaseStartedAt,
        );
      } else {
        void goalClosing.catch(ignoreGoalClose);
      }
    }
  }

  async runAndCheckpointCanonicalEmbeddedHarnessTextTurn(input: {
    execution: SessionExecutionAdmission;
    acceptedAuthority: CurrentEffectiveGrantAuthority | null;
    startReceiptCheck: FencedWorkspaceReceiptCheck | null;
    startedInheritedHistory: ReturnType<
      SessionToolWiring["conversation"]["readInheritedHistory"]
    > | null;
    startedGoalCase: ReturnType<typeof findServedGoalCase> | null;
    requestingOrganisationId: OrganisationId;
    requestId: RequestId;
    runtime: CanonicalEmbeddedHarnessRuntimeSource;
    lease: HarnessTurnLease;
    harnessInstructions: string;
    thinkingLevel?: import("../embedded-harness").EmbeddedHarnessThinkingLevel;
    turnPrompt: string;
    browserContext: TurnPageContext;
    surfaceContext: TurnPageState;
    completion: CanonicalTextTurnCompletionIdentity;
  }): Promise<
    Result<
      CanonicalEmbeddedHarnessTextTurnResult,
      CanonicalEmbeddedHarnessTextTurnError
    >
  > {
    let phaseStartedAt = Date.now();
    const before = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.requestingOrganisationId,
    );
    traceSessionHarnessPreparation(
      input,
      input.lease.turn.turnId,
      "run_session",
      phaseStartedAt,
    );
    if (!before.ok) return before;
    if (before.value.lifecycle.kind !== "processing") {
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "lifecycle_not_processing",
        },
      };
    }
    const receipt = canonicalTextTurnWorkspaceReceipt(
      before.value.lifecycle,
      input.runtime,
    );
    if (!receipt.ok) return receipt;
    phaseStartedAt = Date.now();
    const assignment = readCaseSessionAssignment(this.shared.ctx.storage.sql);
    const inheritedHistory =
      input.startedInheritedHistory ??
      (assignment === null
        ? null
        : this.shared
            .sessionTools()
            .conversation.readInheritedHistory(
              this.shared.env,
              input.execution.scope,
              String(assignment.caseId),
            ));
    void inheritedHistory?.catch(ignoreUnusedForkHistory);
    const verifiedReceipt =
      reusableWorkspaceReceiptCheck(input.startReceiptCheck, receipt.value) ??
      (await verifyWorkspaceRevisionReceipt(
        input.execution.scope,
        input.requestingOrganisationId,
        receipt.value,
      ));
    traceSessionHarnessPreparation(
      input,
      input.lease.turn.turnId,
      "run_workspace_receipt",
      phaseStartedAt,
    );
    if (!verifiedReceipt.ok) {
      return {
        ok: false,
        error: {
          code: "workspace_revision_receipt_invalid",
          reason: verifiedReceipt.error.code,
        },
      };
    }
    phaseStartedAt = Date.now();
    const budgetIdentity = canonicalRunBudgetIdentity(input.lease);
    const reserved = this.shared.ctx.storage.transactionSync(
      reserveRunBudget.bind(null, this.shared.ctx.storage.sql, {
        ...budgetIdentity,
        operationId: `budget_reserve_${budgetIdentity.runId}`,
        turnId: input.lease.turn.turnId,
        continuesTurn: input.runtime.kind === "resume_turn",
        now: Date.now(),
      }),
    );
    if (!reserved.ok) return reserved;
    await armAlarmBy(
      this.shared.ctx.storage,
      reserved.value.deadlineAt + RUN_TIME_STOP_GRACE_MS,
    );
    traceSessionHarnessPreparation(
      input,
      input.lease.turn.turnId,
      "run_budget_admission",
      phaseStartedAt,
    );
    const goalExecution =
      input.startedGoalCase === null || assignment === null
        ? null
        : StartedGoalExecution.start(
            {
              env: this.shared.env,
              storage: this.shared.ctx.storage,
              liveRuns: this.shared.liveGoalRuns,
            },
            input.lease,
            assignment,
            input.requestId,
            input.startedGoalCase,
          );
    let completed;
    try {
      completed = await withSpan("agent.turn", {}, () =>
        this.runCanonicalEmbeddedHarnessTurn({
          execution: input.execution,
          acceptedAuthority: input.acceptedAuthority,
          inheritedHistory,
          goalExecution,
          requestingOrganisationId: input.requestingOrganisationId,
          requestId: input.requestId,
          runtime: input.runtime,
          lease: input.lease,
          harnessInstructions: input.harnessInstructions,
          thinkingLevel: input.thinkingLevel,
          turnPrompt: input.turnPrompt,
          browserContext: input.browserContext,
          surfaceContext: input.surfaceContext,
        }),
      );
    } catch (error) {
      await goalExecution?.close();
      throw error;
    }
    if (!completed.ok) {
      await goalExecution?.close();
      const failed = failCanonicalRunBudget(
        this.shared.ctx.storage,
        budgetIdentity,
        input.lease,
        completed.error,
        Date.now(),
      );
      return failed.ok ? completed : failed;
    }
    phaseStartedAt = Date.now();
    const goalClosed =
      goalExecution === null
        ? null
        : goalExecution
            .close()
            .then(
              traceSessionTurnCompletion.bind(
                null,
                input,
                input.lease.turn.turnId,
                "goal_close",
                phaseStartedAt,
              ),
            );
    const [fenceAfterHarness] = await Promise.all([
      input.execution.isActiveWithWorkspaceReceipt(
        completed.value.binding.workspaceRevisionReceipt,
      ),
      goalClosed,
    ]);
    traceSessionTurnCompletion(
      input,
      input.lease.turn.turnId,
      "placement_check",
      phaseStartedAt,
    );
    if (!fenceAfterHarness.active || !input.execution.isLocallyOpen()) {
      traceTurnCompletionRefused(
        input,
        fenceAfterHarness.active ? "locally_closed" : "fence_inactive",
      );
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "fence_closed",
        },
      };
    }
    phaseStartedAt = Date.now();
    const currentFlowBinding = await readPersistedSessionTurnFlowBinding(
      this.shared.ctx.storage.sql,
      {
        organisationId: String(input.requestingOrganisationId),
        sessionId: String(input.lease.session.sessionId),
        turnId: String(input.lease.turn.turnId),
      },
    );
    if (
      !currentFlowBinding.ok ||
      currentFlowBinding.value === null ||
      currentFlowBinding.value.authorityPartitionDigest !==
        input.lease.authorityPartitionDigest
    ) {
      traceTurnCompletionRefused(
        input,
        !currentFlowBinding.ok
          ? `flow_binding_${currentFlowBinding.error.code}`
          : currentFlowBinding.value === null
            ? "flow_binding_missing"
            : "flow_binding_authority_mismatch",
      );
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "flow_binding_invalid",
        },
      };
    }
    const modelUsageAccepted = acceptCanonicalRunModelUsage(
      this.shared.ctx.storage,
      budgetIdentity,
      completed.value.modelUsage.totalTokens,
      Date.now(),
      true,
    );
    if (!modelUsageAccepted.ok) {
      return modelUsageAccepted;
    }
    const after = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.requestingOrganisationId,
    );
    const settled = settleCanonicalRunBudget(
      this.shared.ctx.storage,
      budgetIdentity,
      after.ok && after.value.lifecycle.kind === "processing"
        ? "succeeded"
        : "cancelled",
      Date.now(),
    );
    if (!after.ok || after.value.lifecycle.kind !== "processing") {
      traceTurnCompletionRefused(
        input,
        after.ok
          ? `lifecycle_${after.value.lifecycle.kind}`
          : "session_unreadable",
      );
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "lifecycle_not_processing",
        },
      };
    }
    if (!settled.ok) return settled;
    const checkpointing = buildTextTurnCheckpointingCommit({
      current: after.value.lifecycle,
      harnessLease: input.lease,
      workspaceRevisionReceipt: receipt.value,
      completion: input.completion,
    });
    if (!checkpointing.ok) return checkpointing;

    const harnessCheckpoint = await this.commitCanonicalHarnessCheckpoint(
      textTurnHarnessCheckpointInput({
        state: after.value.lifecycle,
        binding: completed.value.binding,
        manifest: completed.value.manifest,
        lease: input.lease,
        cursor: completed.value.cursor,
        historyCursor: completed.value.historyCursor,
        checkpoint: completed.value.checkpoint,
        budgetAccount: settled.value,
        budgetAccountDigest: await sessionBudgetAccountDigest(settled.value),
        workspaceRevisionReceipt:
          completed.value.binding.workspaceRevisionReceipt,
        createdAt: input.completion.acceptedAt,
      }),
      checkpointing.value,
    );
    if (!harnessCheckpoint.ok) return harnessCheckpoint;
    traceSessionTurnCompletion(
      input,
      input.lease.turn.turnId,
      "checkpoint_accept",
      phaseStartedAt,
    );

    const finalized = await this.checkpoints.finalizeAcceptedSessionCheckpoint({
      execution: input.execution,
      requestingOrganisationId: input.requestingOrganisationId,
      caller: {
        kind: "turn",
        requestId: input.requestId,
        receiptCheck: fenceAfterHarness.check,
      },
      turnId: input.lease.turn.turnId,
    });
    if (!finalized.ok) return finalized;
    return {
      ok: true,
      value: {
        outcome: finalized.value.outcome,
        finalMessage: finalized.value.finalMessage,
        cursor: finalized.value.cursor,
        checkpoint: finalized.value.checkpoint,
        state: finalized.value.state,
        modelUsage: completed.value.modelUsage,
        flowBinding: finalized.value.flowBinding,
      },
    };
  }

  async prepareCanonicalTextTurn(
    input: CanonicalTextTurnInput,
  ): Promise<
    Result<
      CanonicalEmbeddedHarnessTextTurnResult,
      CanonicalEmbeddedHarnessTextTurnError
    >
  > {
    const execution = await SessionExecutionAdmission.resolve(
      this.shared.env,
      this.shared.ctx.storage,
      input.requestingOrganisationId,
    );
    if (execution === null)
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "execution_unavailable",
        },
      };
    let phaseStartedAt = Date.now();
    const attachments = parseStoredAttachmentList(input.attachments);
    if (!attachments.ok)
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "attachments_invalid",
        },
      };
    const context = await restoreSessionTurnContext(input.context);
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_context",
      phaseStartedAt,
    );
    if (context === null)
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "context_unavailable",
        },
      };
    const surfaceContext = await this.shared
      .sessionTools()
      .pageEffects.normalizeState(input.surfaceContext);
    if (!surfaceContext.ok)
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "surface_context_invalid",
        },
      };
    phaseStartedAt = Date.now();
    const current = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.requestingOrganisationId,
    );
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_session",
      phaseStartedAt,
    );
    if (!current.ok) return current;
    if (current.value.lifecycle.kind !== "sleeping") {
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "lifecycle_not_sleeping",
        },
      };
    }
    const reconciledBudget = reconcileSleepingSessionRunBudget(
      this.shared.ctx.storage,
      current.value.lifecycle.state.identity,
      Date.now(),
    );
    if (!reconciledBudget.ok) return reconciledBudget;
    const routed = sessionOnRunnableRoute(
      current.value.lifecycle,
      input.currentModelRoute,
    );
    if (!routed.ok) return routed;
    const lifecycle = routed.value.lifecycle;
    phaseStartedAt = Date.now();
    const runtime = await canonicalEmbeddedHarnessRuntimeSource(
      this.shared.ctx.storage.sql,
      lifecycle,
      routed.value.adapter,
    );
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_runtime_source",
      phaseStartedAt,
    );
    if (!runtime.ok) return runtime;
    if (hasUnpublishedHarnessCheckpoint(this.shared.ctx.storage.sql)) {
      const published = await this.checkpoints.publishAcceptedCheckpoint({
        execution,
        attempt: "resumed",
        trace: input,
      });
      if (!published.ok) return published;
    }
    if (runtime.value.kind === "restore") {
      this.shared.startedCheckpointPayload = {
        checkpoint: JSON.stringify(runtime.value.checkpoint),
        payload: readCheckpointPayloadForRestore({
          sql: this.shared.ctx.storage.sql,
          bucket: this.shared.env.ARCHIVE,
          root: this.shared.env.DATA_ENCRYPTION_ROOT,
          checkpoint: runtime.value.checkpoint,
        }),
      };
    }
    const assignment = readCaseSessionAssignment(this.shared.ctx.storage.sql);
    if (assignment === null) {
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "assignment_missing",
        },
      };
    }
    phaseStartedAt = Date.now();
    const conversation = this.shared.sessionTools().conversation;
    const inheritedHistory = conversation.readInheritedHistory(
      this.shared.env,
      execution.scope,
      String(assignment.caseId),
    );
    void inheritedHistory.catch(ignoreUnusedForkHistory);
    const sideCaseRead = conversation.readSideCase(
      execution.scope,
      String(assignment.caseId),
    );
    void sideCaseRead.catch(ignoreUnusedSideCaseOrigin);
    const startReceipt = canonicalTextTurnWorkspaceReceipt(
      lifecycle,
      runtime.value,
    );
    const startFenceRead = startReceipt.ok
      ? execution.isActiveWithWorkspaceReceipt(startReceipt.value)
      : execution.isActive().then(fenceWithoutReceiptCheck);
    void startFenceRead.catch(ignoreUnusedStartFence);
    const servedGoalCase = findServedGoalCase(
      this.shared.env,
      execution.scope,
      assignment,
    );
    const acceptedAuthority = await resolveTurnAuthority({
      scope: execution.scope,
      organisationId: input.requestingOrganisationId,
      authority: input.start.requestAuthority,
      userAuthority: acceptedExecutionAuthority(
        assignment.sessionId,
        input.start.turnId,
      ),
      assignment,
    });
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_turn_authority",
      phaseStartedAt,
    );
    if (!acceptedAuthority.ok) return acceptedAuthority;
    phaseStartedAt = Date.now();
    const runtimePreflight =
      await resolveCanonicalEmbeddedHarnessCheckpointBinding({
        registry: this.shared.sessionTools().registry,
        state: lifecycle,
        runtime: runtime.value,
        harnessInstructions: sideCaseHarnessInstructions(
          input.harnessInstructions,
          await sideCaseRead,
        ),
        assignment,
        bakerySurfaceCommands: this.shared
          .sessionTools()
          .pageEffects.authorizedCommands(input.start.requestAuthority),
        turnTools: await turnToolSelection(
          this.shared.sessionTools().mayRequestPermission,
          {
            db: execution.scope.database,
            organisationId: String(execution.scope.organisationId),
            authority: input.start.requestAuthority,
            sessionId: String(assignment.sessionId),
            turnId: String(input.start.turnId),
          },
        ),
      });
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_checkpoint_binding",
      phaseStartedAt,
    );
    if (!runtimePreflight.ok) return runtimePreflight;
    const start = buildCanonicalTextTurnStart({
      current: current.value.lifecycle,
      request:
        "runtimeLease" in input.start
          ? input.start
          : withNextRuntimeGeneration(lifecycle, input.start),
      ...(lifecycle === current.value.lifecycle
        ? {}
        : { modelRoute: lifecycle.state.contract.modelRoute }),
    });
    if (!start.ok) return start;
    phaseStartedAt = Date.now();
    const informationFlow = await prepareSessionInformationFlow({
      sql: this.shared.ctx.storage.sql,
      organisationId: String(input.requestingOrganisationId),
      sessionId: String(start.value.harnessLease.session.sessionId),
      turnId: start.value.harnessLease.turn.turnId,
      authorityPartitionDigest:
        start.value.harnessLease.authorityPartitionDigest,
      contextBundle: context.bundle,
    });
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_information_flow",
      phaseStartedAt,
    );
    if (!informationFlow.ok) {
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "information_flow_unavailable",
        },
      };
    }
    if (input.streamSink !== null) {
      phaseStartedAt = Date.now();
      const sink = await conversation.decideStreamSink(
        acceptedAuthority.value,
        informationFlow.value.binding,
        input.streamSink.channelId,
        this.shared.env,
      );
      traceSessionHarnessPreparation(
        input,
        input.start.turnId,
        "start_stream_sink",
        phaseStartedAt,
      );
      if (!sink.ok && !sinkRefusalAsksPerson(sink.error.code))
        return {
          ok: false,
          error: {
            code: "canonical_text_turn_sink_refused",
            refusal: sink.error.code,
          },
        };
    }
    phaseStartedAt = Date.now();
    const startFence = await startFenceRead;
    if (!startFence.active || !execution.isLocallyOpen())
      return this.shared.ctx.storage.transactionSync(
        failFrozenCanonicalPreparation.bind(
          null,
          this.shared.ctx.storage.sql,
          input,
        ),
      );
    const started = commitStartedSession(this.shared.ctx.storage, {
      acceptedInput: start.value.acceptedInput,
      activatedRuntime: start.value.activatedRuntime,
      attachments: attachments.value,
      links: input.links,
      context,
      informationFlow: informationFlow.value,
      stream: {
        turnId: start.value.harnessLease.turn.turnId,
        requestId: input.requestId,
        organisationId: input.requestingOrganisationId,
        inputDigest: input.inputDigest,
        startedAt: input.start.admittedAt,
      },
    });
    traceSessionHarnessPreparation(
      input,
      input.start.turnId,
      "start_commit",
      phaseStartedAt,
    );
    if (!started.ok) return started;
    try {
      writeHarnessTurnContinuation(this.shared.ctx.storage.sql, {
        kind: "harness_turn_continuation.v1",
        organisationId: input.requestingOrganisationId,
        requestId: input.requestId,
        turnId: start.value.harnessLease.turn.turnId,
        leaseId: start.value.harnessLease.leaseId,
        harnessInstructions: input.harnessInstructions,
        turnPrompt: input.turnPrompt,
        thinkingLevel: input.thinkingLevel ?? null,
        browserContext: input.browserContext,
        completion: input.completion,
        binding: {
          instructionDigest: runtimePreflight.value.binding.instructionDigest,
          toolCatalogDigest: runtimePreflight.value.binding.toolCatalogDigest,
          modelRouteDigest: runtimePreflight.value.binding.modelRouteDigest,
          workspaceRevision: runtimePreflight.value.binding.workspaceRevision,
          policyRevision: runtimePreflight.value.binding.policyRevision,
        },
      });
      const completed =
        await this.runAndCheckpointCanonicalEmbeddedHarnessTextTurn({
          execution,
          acceptedAuthority: acceptedAuthority.value,
          startReceiptCheck: startFence.check,
          startedInheritedHistory: inheritedHistory,
          startedGoalCase: servedGoalCase,
          requestingOrganisationId: input.requestingOrganisationId,
          requestId: input.requestId,
          runtime: runtimePreflight.value.runtime,
          lease: start.value.harnessLease,
          harnessInstructions: input.harnessInstructions,
          thinkingLevel: input.thinkingLevel,
          turnPrompt: input.turnPrompt,
          browserContext: input.browserContext,
          surfaceContext: surfaceContext.value,
          completion: input.completion,
        });
      if (
        !completed.ok &&
        finalizationPendingFor(
          this.shared.ctx.storage.sql,
          start.value.harnessLease.turn.turnId,
        )
      ) {
        traceWarn("session.turn_completion_deferred", {
          requestId: input.requestId,
          organisation_id: input.requestingOrganisationId,
          session_id: start.value.harnessLease.session.sessionId,
          turn_id: start.value.harnessLease.turn.turnId,
          reason: completed.error.code,
        });
        await this.checkpoints.scheduleCheckpointFinalization();
      } else if (!completed.ok) {
        traceWarn("session.embedded_turn_failed", {
          requestId: input.requestId,
          organisation_id: input.requestingOrganisationId,
          session_id: start.value.harnessLease.session.sessionId,
          turn_id: start.value.harnessLease.turn.turnId,
          reason: completed.error.code,
          budget_dimension:
            completed.error.code === "budget_exhausted"
              ? completed.error.exhaustion.dimension
              : null,
          budget_tokens:
            completed.error.code === "budget_exhausted"
              ? completed.error.exhaustion.observedUsage.tokens
              : null,
          detail: embeddedHarnessFailureDetail(completed.error),
        });
        const cancelled = await this.resolveFailedTurn({
          organisationId: input.requestingOrganisationId,
          lease: start.value.harnessLease,
          cancellationId:
            completed.error.code === "budget_exhausted"
              ? `cancel_${completed.error.exhaustion.exhaustionId}`
              : `cancel_${input.requestId}`,
          correlationId:
            completed.error.code === "budget_exhausted"
              ? completed.error.exhaustion.exhaustionId
              : input.requestId,
          acceptedAt: Date.now(),
        });
        if (!cancelled.ok) {
          traceWarn("session.failed_turn_cancellation_deferred", {
            requestId: input.requestId,
            organisation_id: input.requestingOrganisationId,
            session_id: start.value.harnessLease.session.sessionId,
            turn_id: start.value.harnessLease.turn.turnId,
            failure_reason: completed.error.code,
            cancellation_reason: cancelled.error.code,
          });
        }
        failSessionTurnStream(
          this.shared.ctx.storage.sql,
          start.value.harnessLease.turn.turnId,
          completed.error.code,
          input.completion.acceptedAt,
        );
      }
      return completed;
    } finally {
      finishHarnessTurnContinuation(
        this.shared.ctx.storage.sql,
        start.value.harnessLease.turn.turnId,
      );
    }
  }

  async resolveFailedTurn(input: {
    readonly organisationId: OrganisationId;
    readonly lease: HarnessTurnLease;
    readonly cancellationId: string;
    readonly correlationId: string;
    readonly acceptedAt: number;
  }): Promise<Result<null, CanonicalEmbeddedHarnessTextTurnError>> {
    const current = await readCanonicalSessionForPersistence(
      this.shared.persistence,
      this.shared.ctx.storage.sql,
      input.organisationId,
    );
    if (!current.ok) return current;
    if (current.value.lifecycle.kind !== "processing") {
      return {
        ok: false,
        error: {
          code: "canonical_text_turn_state_invalid",
          reason: "lifecycle_not_processing",
        },
      };
    }
    const cancellation = buildTextTurnCancellationStartedCommit({
      current: current.value.lifecycle,
      harnessLease: input.lease,
      cancellation: {
        cancellationId: input.cancellationId,
        correlationId: input.correlationId,
        acceptedAt: Math.min(input.acceptedAt, input.lease.expiresAt - 1),
      },
    });
    if (!cancellation.ok) return cancellation;
    const resolved = await this.cancelCanonicalEmbeddedHarnessTurn(
      cancellation.value,
    );
    return resolved.ok ? { ok: true, value: null } : resolved;
  }
}

function finalizationPendingFor(sql: SqlStorage, turnId: string): boolean {
  const pending = readAcceptedCheckpointFinalization(sql);
  return (
    pending.ok &&
    pending.value.kind === "pending" &&
    pending.value.finalization.current.state.turnId === turnId
  );
}

function inheritedHistoryInstructions(
  instructions: string,
  inherited: InheritedChatHistory,
): string {
  if (inherited.history.entries.length === 0) return instructions;
  const start =
    inherited.source === "fork"
      ? "This chat is a fork. Earlier messages and settled tool results are inherited history."
      : "Earlier messages of this chat and their settled tool results are inherited history.";
  return `${instructions}\n\n${start} Execute only the newly accepted request. Prior approvals and effects cannot authorize new actions. Shared workspaces have their current state; inspect their current revision before editing.`;
}

export type SessionHarnessTurnsRpc = Pick<
  SessionHarnessTurns,
  "cancelCanonicalEmbeddedHarnessTurn" | "commitCanonicalHarnessCheckpoint"
>;

function sessionOnRunnableRoute(
  lifecycle: Variant<AgentSessionLifecycle, "sleeping">,
  currentModelRoute: ModelRoute | undefined,
): Result<
  Readonly<{
    lifecycle: Variant<AgentSessionLifecycle, "sleeping">;
    adapter: EmbeddedHarnessAdapter;
  }>,
  EmbeddedHarnessAdapterError
> {
  const contract = lifecycle.state.contract;
  const pinned = selectEmbeddedHarnessAdapterForModelRoute(contract.modelRoute);
  if (pinned.ok)
    return { ok: true, value: { lifecycle, adapter: pinned.value } };
  if (
    pinned.error.code !== "embedded_harness_model_unsupported" ||
    currentModelRoute === undefined
  )
    return pinned;
  const current = selectEmbeddedHarnessAdapterForModelRoute(currentModelRoute);
  if (
    !current.ok ||
    current.value.manifest.harnessBuild !== contract.runtimeRevision
  )
    return pinned;
  return {
    ok: true,
    value: {
      lifecycle: {
        ...lifecycle,
        state: {
          ...lifecycle.state,
          contract: { ...contract, modelRoute: currentModelRoute },
        },
      },
      adapter: current.value,
    },
  };
}
