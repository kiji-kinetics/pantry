import { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { type SessionId, type OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import { readCanonicalSessionForPersistence } from "../agent-session-canonical";
import {
  canAdmitSessionWork,
  isPortalChatCleanupPlacementActive,
  readPortalChatErasure,
  PORTAL_CHAT_ERASURE_KEY,
  type PortalChatCleanupError,
  type PortalChatCleanupRequest,
  type PortalChatErasure,
} from "../portal-chat-cleanup";
import { eraseActorContentSql } from "@kiji-kinetics/actor-runtime/actors/placement-execution-quiescence";
import type { ActorExportError } from "@kiji-kinetics/actor-runtime/actors/actor-export";
import type { ActorActivationIdentity } from "@kiji-kinetics/actor-runtime/actors/actor-registry";
import {
  hasActorActivation,
  inspectActorActivation,
} from "@kiji-kinetics/actor-runtime/actors/actor-activation";
import type { Variant } from "@kiji-kinetics/type-utils";
import { errorMessage } from "@kiji-kinetics/std";
import { sessionPlacementR2Keys } from "./support";
import { attachmentPrefix } from "../../messages/attachment-reachability";

import type { SessionShared } from "./session-shared";

/**
 * The cleanup of a Portal chat in its Session: the erasure of the content,
 * and the wait for the work that runs (Refactor 17, step A1.9). It is a
 * module of the Session actor and gets the shared state.
 */
export class SessionPortalChatCleanup {
  constructor(private readonly shared: SessionShared) {}

  async admitPortalChatCleanup(
    input: PortalChatCleanupRequest,
  ): Promise<Result<void, PortalChatCleanupError>> {
    try {
      const execution = await OrganisationExecutionScope.resolveAtPlacement(
        this.shared.env,
        input.requestingOrganisationId,
        input.placement,
      );
      if (
        !execution.ok ||
        !(await isPortalChatCleanupPlacementActive(
          execution.value.database,
          input,
        ))
      )
        return { ok: false, error: { code: "chat_cleanup_conflict" } };
      let erasure = await readPortalChatErasure(this.shared.ctx.storage);
      if (
        erasure !== null &&
        (erasure.organisationId !== input.requestingOrganisationId ||
          erasure.sessionId !== input.sessionId)
      )
        throw new Error("session_organisation_mismatch");
      if (erasure === null) {
        const session = await readCanonicalSessionForPersistence(
          this.shared.persistence,
          this.shared.ctx.storage.sql,
          input.requestingOrganisationId,
        );
        if (!session.ok) throw new Error(session.error.code);
        if (session.value.sessionId !== input.sessionId)
          throw new Error("session_identity_mismatch");
        erasure = {
          kind: "pending",
          organisationId: input.requestingOrganisationId,
          sessionId: input.sessionId,
          objectKeys: [
            ...new Set([
              ...input.objectKeys,
              ...sessionPlacementR2Keys(this.shared.ctx.storage.sql),
            ]),
          ],
        };
      }
      // A placement read may finish after export has closed local admission.
      if (!canAdmitSessionWork(this.shared.ctx.storage.sql, input))
        return { ok: false, error: { code: "chat_cleanup_conflict" } };
      if (erasure.kind === "erased") return { ok: true, value: undefined };
      await this.shared.ctx.storage.put(PORTAL_CHAT_ERASURE_KEY, erasure);
      await this.finishPortalChatCleanup(erasure);
      return { ok: true, value: undefined };
    } catch (error) {
      return {
        ok: false,
        error: { code: "chat_cleanup_failed", detail: errorMessage(error) },
      };
    }
  }

  private async finishPortalChatCleanup(
    erasure: Variant<PortalChatErasure, "pending">,
  ): Promise<void> {
    await this.shared.activeMessagePreparation?.cancel();
    await this.shared.activeEmbeddedHarnessTurn?.turn.cancel();
    // An archive write that is in flight would put the checkpoint back after
    // the delete below.
    await this.shared.checkpointPublication;
    await this.shared.ctx.storage.deleteAlarm();
    this.shared.ctx.storage.transactionSync(
      eraseActorContentSql.bind(null, this.shared.ctx.storage.sql),
    );
    const keys: string[] = [];
    for (const key of (await this.shared.ctx.storage.list()).keys()) {
      if (key !== PORTAL_CHAT_ERASURE_KEY) keys.push(key);
    }
    if (keys.length > 0) await this.shared.ctx.storage.delete(keys);
    // The files of the chat stay for the daily file collection: another chat
    // may name the same stored file (Plan 112).
    const files = attachmentPrefix(erasure.organisationId);
    const owned = erasure.objectKeys.filter((key) => !key.startsWith(files));
    if (owned.length > 0) await this.shared.env.ARCHIVE.delete(owned);
    await this.shared.ctx.storage.put(PORTAL_CHAT_ERASURE_KEY, {
      kind: "erased",
      organisationId: erasure.organisationId,
      sessionId: erasure.sessionId,
    } satisfies PortalChatErasure);
  }

  /**
   * Removes the whole database of an erased Session (Plan 112). The row
   * erase keeps the tables and indexes, about 80% of the stored bytes. The
   * caller retired the registry row first, so no route wakes the Actor
   * again. Only the erasure record stays, so that a later call still knows
   * that this Session held a chat that is gone. An object with no
   * activation holds no history: an earlier release emptied it, or a
   * placement move copied the retired row to a new, empty object. The
   * tables that this call's wake made go too.
   */
  async releaseErasedPortalChatStorage(
    activation: ActorActivationIdentity,
  ): Promise<Result<void, PortalChatCleanupError>> {
    try {
      const identity = activation.identity;
      const storage = this.shared.ctx.storage;
      if (identity.objectKind !== "session")
        return { ok: false, error: { code: "chat_cleanup_conflict" } };
      const erasure = await readPortalChatErasure(storage);
      if (
        erasure !== null &&
        (erasure.organisationId !== identity.organisationId ||
          erasure.sessionId !== identity.logicalObjectId)
      )
        return { ok: false, error: { code: "chat_cleanup_conflict" } };
      if (hasActorActivation(storage.sql)) {
        const current = inspectActorActivation(storage.sql, activation);
        // A placement move that exports this Actor keeps its database.
        if (
          erasure?.kind !== "erased" ||
          current.kind !== "match" ||
          !canAdmitSessionWork(storage.sql, {
            requestingOrganisationId: identity.organisationId,
            sessionId: identity.logicalObjectId,
            placement: activation.placement,
          })
        )
          return { ok: false, error: { code: "chat_cleanup_conflict" } };
      }
      await storage.deleteAlarm();
      await storage.deleteAll();
      if (erasure !== null) await storage.put(PORTAL_CHAT_ERASURE_KEY, erasure);
      return { ok: true, value: undefined };
    } catch (error) {
      return {
        ok: false,
        error: { code: "chat_cleanup_failed", detail: errorMessage(error) },
      };
    }
  }

  async drainPortalChatCleanup(identity: {
    readonly organisationId: OrganisationId;
    readonly sessionId: SessionId;
  }): Promise<Result<null, ActorExportError>> {
    try {
      const cleanup = await this.shared.portalChatCleanup;
      if (
        cleanup !== null &&
        !cleanup.ok &&
        cleanup.error.code === "chat_cleanup_failed"
      )
        return {
          ok: false,
          error: { code: "actor_cleanup_failed", detail: cleanup.error.detail },
        };
      const erasure = await readPortalChatErasure(this.shared.ctx.storage);
      if (
        erasure !== null &&
        (erasure.organisationId !== identity.organisationId ||
          erasure.sessionId !== identity.sessionId)
      )
        throw new Error("session_organisation_mismatch");
      if (erasure?.kind === "pending")
        await this.finishPortalChatCleanup(erasure);
      await this.shared.activeMessagePreparation?.cancel();
      await this.shared.activeEmbeddedHarnessTurn?.turn.cancel();
      const transientExecutions = [...this.shared.transientExecutions];
      for (const transient of transientExecutions) {
        if (transient.execution.state.kind === "running") {
          const cancelled = await transient.execution.state.turn.cancel();
          if (!cancelled.ok) throw new Error(cancelled.error.detail);
        }
      }
      const execution = await this.shared.canonicalTurn;
      if (execution !== null && !execution.ok) return execution;
      // A checkpoint's archive write continues after its turn's call.
      await this.shared.checkpointPublication;
      for (const transient of transientExecutions) {
        const settled = await transient.settlement;
        if (!settled.ok) return settled;
      }
      return { ok: true, value: null };
    } catch (error) {
      return {
        ok: false,
        error: { code: "actor_cleanup_failed", detail: errorMessage(error) },
      };
    }
  }
}
