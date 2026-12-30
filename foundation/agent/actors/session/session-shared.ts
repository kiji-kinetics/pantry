import {
  markSteeringInputJournaled,
  steeringInputsToJournal,
  turnTriggerEntryId,
} from "../harness-steering";
import { armAlarmBy } from "@kiji-kinetics/actor-runtime/actors/lifecycle/actor-alarm";
import type {
  AcceptedInputRef,
  HarnessTurnLease,
} from "@kiji-kinetics/contracts";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  parseCaseId,
  parseOrganisationId,
  newRequestId,
  type SessionId,
} from "@kiji-kinetics/kernel/ids";
import { traceLog, traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import { resolveActiveCaseActorAtPlacement } from "@kiji-kinetics/actor-runtime/actors/actor-router";
import type { PlacedActorRpc } from "@kiji-kinetics/actor-runtime/actors/actor-stubs";
import { type AgentSessionPersistence } from "../agent-session-schema";
import { SessionExecutionAdmission } from "../session-execution-admission";
import { type CanonicalHarnessCheckpointPayload } from "../agent-session-harness-checkpoint";
import { ActiveAttachmentPreparationControl } from "../message-attachment-preparation";
import { releaseEndedCodeModeExecutions } from "../agent-session-code-mode-settlement";
import type { EmbeddedHarnessActiveTurn } from "../embedded-harness";
import { type PortalChatCleanupError } from "../portal-chat-cleanup";
import type { ActorExportError } from "@kiji-kinetics/actor-runtime/actors/actor-export";
import { errorMessage } from "@kiji-kinetics/std";
import { deferredExecutionRelease } from "./replay";
import {
  CODE_MODE_RELEASE_RETRY_MS,
  type TrackedTransientSessionExecution,
} from "./support";
import type { SessionToolWiring } from "./tool-wiring";
import type {
  CanonicalHarnessEventError,
  CheckpointPublicationError,
} from "./types";
import {
  acceptHarnessEvent,
  appendHarnessHistory,
  type AcceptHarnessEventInput,
  type AppendHarnessHistoryInput,
  type HarnessAuthorityError,
  type HarnessEventAcceptance,
  type HarnessHistoryAcceptanceWithUsage,
} from "../agent-session-harness-authority";

export interface CaseSteeringRpc {
  acceptSteeringInput(
    raw: unknown,
  ): Promise<
    Result<
      { readonly kind: "accepted" | "duplicate" },
      { readonly code: string }
    >
  >;
}

export class SessionShared {
  constructor(
    private readonly actor: Readonly<{
      ctx(): DurableObjectState;
      env(): Env;
    }>,
    readonly sessionTools: () => SessionToolWiring,
  ) {}

  get ctx(): DurableObjectState {
    return this.actor.ctx();
  }

  get env(): Env {
    return this.actor.env();
  }

  persistence!: AgentSessionPersistence;

  portalChatCleanup: Promise<Result<void, PortalChatCleanupError>> | null =
    null;

  portalChatQuiescence: Promise<Result<null, ActorExportError>> | null = null;

  canonicalTurn: Promise<Result<null, ActorExportError>> | null = null;

  startedCheckpointPayload: {
    readonly checkpoint: string;
    readonly payload: CanonicalHarnessCheckpointPayload;
  } | null = null;

  checkpointPublication: Promise<
    Result<null, CheckpointPublicationError>
  > | null = null;

  readonly transientExecutions = new Set<TrackedTransientSessionExecution>();

  readonly liveGoalRuns = new Set<string>();

  activeMessagePreparation: ActiveAttachmentPreparationControl | null = null;

  activeEmbeddedHarnessTurn: {
    readonly leaseId: HarnessTurnLease["leaseId"];
    readonly lease: HarnessTurnLease;
    readonly acceptedInput: AcceptedInputRef;
    readonly execution: SessionExecutionAdmission;
    readonly turn: EmbeddedHarnessActiveTurn;
  } | null = null;

  async releaseEndedExecutions(): Promise<void> {
    const released = await releaseEndedCodeModeExecutions({
      env: this.env,
      storage: this.ctx.storage,
      now: Date.now(),
    }).catch(deferredExecutionRelease);
    if (released.deferred)
      await armAlarmBy(
        this.ctx.storage,
        Date.now() + CODE_MODE_RELEASE_RETRY_MS,
      );
  }

  async journalPlacedSteeringInputs(
    input: {
      readonly execution: SessionExecutionAdmission;
      readonly lease: HarnessTurnLease;
    },
    sessionId: SessionId,
  ): Promise<void> {
    const turnId = String(input.lease.turn.turnId);
    const placed = steeringInputsToJournal(
      this.ctx.storage.sql,
      sessionId,
      turnId,
    );
    const triggerEntryId = turnTriggerEntryId(turnId);
    if (placed.length === 0 || triggerEntryId === null) return;
    try {
      const organisationId = parseOrganisationId(
        input.lease.session.organisationId,
      );
      if (!organisationId.ok) throw new Error("steering_organisation_invalid");
      for (const steering of placed) {
        if (steering.inputRef.kind !== "case")
          throw new Error("steering_input_not_case");
        const caseId = parseCaseId(steering.inputRef.caseId);
        if (!caseId.ok) throw new Error("steering_case_invalid");
        const caseActor = await resolveActiveCaseActorAtPlacement<
          PlacedActorRpc & CaseSteeringRpc
        >({
          env: this.env,
          namespace: this.env.CASE,
          organisationId: organisationId.value,
          caseId: caseId.value,
          placement: input.execution.scope.placement,
          now: Date.now(),
        });
        if (!caseActor.ok) throw new Error(caseActor.error.code);
        const journaled = await caseActor.value.acceptSteeringInput({
          caseId: steering.inputRef.caseId,
          assignmentId: steering.inputRef.assignmentId,
          inputId: steering.inputId,
          triggerEntryId,
          content: { kind: "user_message", message: steering.message },
          requestAuthority: input.lease.requestAuthority,
          acceptedAt: steering.admittedAt,
        });
        if (!journaled.ok) throw new Error(journaled.error.code);
        markSteeringInputJournaled(
          this.ctx.storage.sql,
          sessionId,
          steering.inputId,
          Date.now(),
        );
      }
    } catch (error) {
      traceWarn("agent_session.steering_journal_failed", {
        requestId: newRequestId(),
        turn_id: turnId,
        error: errorMessage(error).slice(0, 300),
      });
    }
  }

  async acceptCanonicalHarnessEvent(
    input: AcceptHarnessEventInput,
  ): Promise<Result<HarnessEventAcceptance, CanonicalHarnessEventError>> {
    return acceptHarnessEvent(this.ctx.storage, input);
  }

  async appendHarnessHistory(
    input: AppendHarnessHistoryInput,
  ): Promise<
    Result<
      HarnessHistoryAcceptanceWithUsage,
      | HarnessAuthorityError
      | { readonly code: "canonical_session_schema_mismatch" }
    >
  > {
    const appendStartedAt = Date.now();
    const result = await appendHarnessHistory(this.ctx.storage, input);
    if (result.ok) {
      traceLog("session.harness_history_append_metrics", {
        requestId: newRequestId(),
        session_id: input.sessionId,
        turn_id: input.turn.turnId,
        outcome: result.value.kind,
        entry_count: result.value.usage.entryCount,
        durable_bytes: result.value.usage.inlineBytes,
        append_duration_ms: Date.now() - appendStartedAt,
      });
    }
    return result;
  }
}
