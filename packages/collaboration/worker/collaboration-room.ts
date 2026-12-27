import { assertNever } from "@kiji-kinetics/std";
import {
  authorizeSessionTurnExecution,
  type SessionTurnExecution,
} from "@kiji-kinetics/conversation/chat/turn-access";
import {
  COLLABORATION_SOCKET_LIMIT,
  type CollaborationAgentActivity,
  type CollaborationParticipant,
  type EncodedValue,
  type PresenceClientMessage,
} from "@kiji-kinetics/collaboration";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import { listOrganisationMembers } from "@kiji-kinetics/tenancy/data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import type {
  ControlSessionId,
  OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import type { UserId } from "@kiji-kinetics/control-api/ids";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { isOrganisationExecutionActive } from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import { socketSessionMembership } from "@kiji-kinetics/agent/actors/socket-session-access";
import {
  RoomSockets,
  accessRevoked,
  placementConflict,
  type CollaborationParticipantAccess,
  type CollaborationParticipantCheck,
  type CollaborationSocketFeatures,
  type CollaborationSocketRoute,
  type RoomFailureCodes,
} from "./room-sockets";

export {
  PRESENCE_ACCESS_REUSE_MS,
  accessRevoked,
  collaborationSocketFeatures,
  collaborationSocketRoute,
  openRoomSockets,
  type CollaborationParticipantAccess,
  type CollaborationParticipantCheck,
  type CollaborationRoomKind,
  type CollaborationRoomSocket,
  type CollaborationSocketRoom,
  type CollaborationSocketRoute,
} from "./room-sockets";

/** What a client sends to a room of a shared document. */
type DocumentClientMessage<Update, StateVector> =
  | Readonly<{ kind: "sync_request"; stateVector: StateVector }>
  | Readonly<{ kind: "submit_update"; updateId: string; update: Update }>;

type CollaborationRoomClientMessage<Update, StateVector, Selection> =
  PresenceClientMessage<Selection> | DocumentClientMessage<Update, StateVector>;

export type CollaborationRoomServerMessage<
  Update,
  StateVector,
  Selection,
  Metadata,
  FailureCode extends string,
> =
  | Readonly<{
      kind: "sync_response";
      serverStateVector: StateVector;
      missingUpdate: Update;
      metadata: Metadata;
      access: "read" | "edit";
      sessionId: string;
    }>
  | Readonly<{ kind: "update_accepted"; updateId: string }>
  | Readonly<{ kind: "update_broadcast"; update: Update }>
  | Readonly<{
      kind: "presence_changed";
      participants: readonly CollaborationParticipant<Selection>[];
      agents: readonly CollaborationAgentActivity[];
    }>
  | Readonly<{ kind: "failure"; code: FailureCode }>;

export type CollaborationRoomProtocol<
  Update,
  StateVector,
  Selection,
  Metadata,
  FailureCode extends string,
> = Readonly<{
  frameLimit: number;
  failureCodes: RoomFailureCodes<FailureCode>;
  parseClientMessage(
    frame: unknown,
  ): Result<
    CollaborationRoomClientMessage<Update, StateVector, Selection>,
    Readonly<{ code: FailureCode }>
  >;
  encodeServerMessage(
    message: CollaborationRoomServerMessage<
      Update,
      StateVector,
      Selection,
      Metadata,
      FailureCode
    >,
  ): string;
}>;

type CollaborationRoomDocument<
  Update,
  StateVector,
  FailureCode extends string,
> = Readonly<{
  apply(update: Update): Result<null, Readonly<{ code: FailureCode }>>;
  state(): Result<EncodedValue, Readonly<{ code: FailureCode }>>;
  stateVector(): Result<StateVector, Readonly<{ code: FailureCode }>>;
  syncUpdate(
    stateVector: StateVector,
  ): Result<Update, Readonly<{ code: FailureCode }>>;
  destroy(): void;
}>;

export type CollaborationRoomBacking<
  Document,
  Metadata,
  FailureCode extends string,
> = Readonly<{
  initialize(
    userId: UserId,
    scope: OrganisationExecutionScope,
  ): Promise<Result<null, Readonly<{ code: FailureCode }>>>;
  readDocument(): Result<Document, Readonly<{ code: FailureCode }>>;
  readForSync(
    scope: OrganisationExecutionScope,
  ): Promise<
    Result<
      Readonly<{ document: Document; metadata: Metadata }>,
      Readonly<{ code: FailureCode }>
    >
  >;
  persist(state: Uint8Array, userId: UserId): void;
  /**
   * The feature's own check of one participant, after the role check passed.
   * It may lower `edit` to `read`, refuse the participant, or report that it
   * could not run. A room without it gives each role its usual access.
   */
  participantAccess?(
    participant: CollaborationParticipantCheck,
    scope: OrganisationExecutionScope,
  ): Promise<CollaborationParticipantAccess>;
}>;

export type CollaborationMutationOrigin =
  | Readonly<{
      kind: "session_turn";
      execution: SessionTurnExecution;
      controlSessionId?: never;
    }>
  | Readonly<{
      kind: "control_session";
      controlSessionId: ControlSessionId;
      execution?: never;
    }>
  /**
   * An operation (FND-12). Its gate checked the role of the person, the
   * information flow and the decision. `through` says who made the call.
   */
  | Readonly<{
      kind: "operation";
      through: "page" | "voice" | "agent";
      controlSessionId?: never;
      execution?: never;
    }>;

export type CollaborationMutationAuthority = Readonly<{
  origin: CollaborationMutationOrigin;
  scope: OrganisationExecutionScope;
  userId: UserId;
  deadlineAt: number;
}>;

type ActiveAgentOperation = {
  readonly activity: CollaborationAgentActivity;
  readonly authority: CollaborationMutationAuthority;
  pending: number;
};
// An agent's edit takes a few milliseconds, too short for a person to see.
// After an accepted edit, the room keeps the agent's label on its target for
// this long, or until the same agent starts its next edit. The label grants
// nothing and is not checked again: the turn often ends inside the hold.
const AGENT_ACTIVITY_HOLD_MS = 5_000;
type HeldAgentActivity = Readonly<{
  activity: CollaborationAgentActivity;
  timer: ReturnType<typeof setTimeout>;
}>;
// A draft preview (Plan 40B phase 7, slices 3 and 4): the edit that the
// model writes now, before the Session runs it. It lasts this long after its
// last frame, so a stream that stops leaves no box on the board. The room
// admits the agent again at most this often while a preview streams.
const AGENT_PREVIEW_LIFETIME_MS = 6_000;
const AGENT_PREVIEW_ADMISSION_MS = 2_000;
type AgentPreview = {
  readonly activity: CollaborationAgentActivity;
  readonly authority: CollaborationMutationAuthority;
  readonly admittedAt: number;
  readonly timer: ReturnType<typeof setTimeout>;
};
type AgentOperationRegistration =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "active"; key: string; entry: ActiveAgentOperation }>;

type CollaborationMutation<Update, Value, Error> = () => Result<
  Readonly<{ value: Value; update: Update | null }>,
  Error
>;

export class CollaborationRoom<
  Update,
  StateVector,
  Selection,
  Metadata,
  FailureCode extends string,
  Document extends CollaborationRoomDocument<Update, StateVector, FailureCode>,
> {
  readonly #storage: DurableObjectStorage;
  readonly #env: Env;
  readonly #organisationId: OrganisationId;
  readonly #protocol: CollaborationRoomProtocol<
    Update,
    StateVector,
    Selection,
    Metadata,
    FailureCode
  >;
  readonly #backing: CollaborationRoomBacking<Document, Metadata, FailureCode>;
  readonly #sockets: RoomSockets<
    Selection,
    FailureCode,
    DocumentClientMessage<Update, StateVector>
  >;
  readonly #agents = new Map<string, ActiveAgentOperation>();
  // Keyed by the agent's Session: one held label for each agent.
  readonly #heldAgents = new Map<string, HeldAgentActivity>();
  // Keyed by the agent's Session and the preview's operation.
  readonly #previews = new Map<string, AgentPreview>();

  constructor(
    input: Readonly<{
      ctx: DurableObjectState;
      env: Env;
      organisationId: OrganisationId;
      protocol: CollaborationRoomProtocol<
        Update,
        StateVector,
        Selection,
        Metadata,
        FailureCode
      >;
      backing: CollaborationRoomBacking<Document, Metadata, FailureCode>;
      route: CollaborationSocketRoute;
      closeReason: string;
      onEmpty: () => void;
    }>,
  ) {
    this.#storage = input.ctx.storage;
    this.#env = input.env;
    this.#organisationId = input.organisationId;
    this.#protocol = input.protocol;
    this.#backing = input.backing;
    const protocol = input.protocol;
    const backing = input.backing;
    this.#sockets = new RoomSockets({
      ctx: input.ctx,
      env: input.env,
      organisationId: input.organisationId,
      route: input.route,
      closeReason: input.closeReason,
      onEmpty: input.onEmpty,
      frameLimit: protocol.frameLimit,
      failureCodes: protocol.failureCodes,
      parse: (frame) => protocol.parseClientMessage(frame),
      handle: this.#message.bind(this),
      presenceFrame: (participants) =>
        protocol.encodeServerMessage({
          kind: "presence_changed",
          participants,
          agents: this.#visibleAgents(),
        }),
      failureFrame: (code) =>
        protocol.encodeServerMessage({ kind: "failure", code }),
      participantAccess:
        backing.participantAccess === undefined
          ? undefined
          : backing.participantAccess.bind(backing),
      beforePresence: this.#checkAgents.bind(this),
      release: this.#releaseAgents.bind(this),
    });
  }

  open(
    authorized: AuthorizedOrganisationRequest,
    displayName: string,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures = {
      pointerAnchors: false,
      signals: false,
    },
  ): Promise<Response> {
    return this.#sockets.open(authorized, displayName, scope, features, () =>
      this.#backing.initialize(authorized.authenticated.session.userId, scope),
    );
  }

  /** A message on one of this room's sockets, from the Actor's handler. */
  receive(socket: WebSocket, data: string | ArrayBuffer): void {
    this.#sockets.receive(socket, data);
  }

  /** A socket of this room closed or failed, from the Actor's handler. */
  closed(socket: WebSocket): void {
    this.#sockets.closed(socket);
  }

  /**
   * Closes sockets whose client stopped answering and sockets whose access
   * ended, then sends presence once. The Actor's alarm runs it.
   */
  sweep(): Promise<void> {
    return this.#sockets.sweep();
  }

  /**
   * Ends each socket with a final failure, after the feature closed the
   * document. It runs after the work that the queue already holds.
   */
  end(code: FailureCode): Promise<void> {
    return this.#sockets.end(code);
  }

  /**
   * Sends a signal of the protocol, a frame with no content such as
   * `changed`, to each socket whose access holds and whose page said at the
   * open that it reads signals (`?signals=1`). A page of an older bundle
   * refuses a kind that it does not know. The page reads the data through
   * its checked routes.
   */
  signal(frame: string): Promise<void> {
    return this.#sockets.signal([frame], true);
  }

  /**
   * Runs one change of the document for a person or an agent, after the same
   * admission as an edit. `stored_access_ended`: the change is stored and the
   * other sockets have it, but the editor's access ended while it committed,
   * so the result holds no document content.
   */
  async mutate<Value, Error extends Readonly<{ code: string }>>(
    authority: CollaborationMutationAuthority,
    mutation: CollaborationMutation<Update, Value, Error>,
    activity: CollaborationAgentActivity | null = null,
  ): Promise<
    Result<
      Value,
      | Error
      | Readonly<{
          code:
            | "access_revoked"
            | "organisation_placement_conflict"
            | "room_full"
            | "stored_access_ended";
        }>
    >
  > {
    this.#sockets.holdWork();
    let registration: AgentOperationRegistration = { kind: "none" };
    let accepted = false;
    try {
      if (activity !== null) {
        if (!showsAgent(authority.origin, activity)) return accessRevoked();
        const admission = await this.#admitMutation(authority);
        if (!admission.ok) return admission;
        const key = JSON.stringify([
          activity.agent.sessionId,
          activity.operationId,
        ]);
        let entry = this.#agents.get(key);
        if (entry === undefined) {
          if (this.#agents.size >= COLLABORATION_SOCKET_LIMIT)
            return { ok: false, error: { code: "room_full" } };
          entry = { activity, authority, pending: 0 };
          this.#agents.set(key, entry);
        }
        entry.pending++;
        registration = { kind: "active", key, entry };
        this.#releaseHeldAgent(activity.agent.sessionId);
        // The real edit takes the place of the agent's draft preview.
        this.#releasePreviews(activity.agent.sessionId);
      }
      const result = await this.#sockets.enqueue(
        (this.#mutate<Value, Error>).bind(this, authority, mutation),
      );
      accepted = result.ok;
      return result;
    } finally {
      if (registration.kind === "active") {
        if (this.#agents.get(registration.key) === registration.entry) {
          registration.entry.pending--;
          if (registration.entry.pending === 0) {
            this.#agents.delete(registration.key);
            if (accepted)
              this.#holdAgent(appliedActivity(registration.entry.activity));
          }
        }
        await this.#sockets.enqueue(
          this.#sockets.refreshPresence.bind(this.#sockets, "reuse"),
        );
      }
      await this.#sockets.releaseWork();
    }
  }

  /**
   * Shows the edit that an agent's model writes now, before the Session runs
   * it (Plan 40B phase 7). The Session sends it only after the checks of the
   * edit pass; the room admits the agent as it admits an edit. A preview
   * changes nothing: it is presence, and the room never stores it.
   */
  async preview(
    authority: CollaborationMutationAuthority,
    activity: CollaborationAgentActivity,
  ): Promise<
    Result<
      null,
      Readonly<{
        code:
          "access_revoked" | "organisation_placement_conflict" | "room_full";
      }>
    >
  > {
    if (
      authority.origin.kind !== "session_turn" ||
      activity.agent.sessionId !== authority.origin.execution.sessionId
    )
      return accessRevoked();
    if (this.#sockets.dropped) return { ok: true, value: null };
    this.#sockets.holdWork();
    try {
      const key = JSON.stringify([
        activity.agent.sessionId,
        activity.operationId,
      ]);
      const before = this.#previews.get(key);
      let admittedAt = before?.admittedAt ?? 0;
      if (Date.now() - admittedAt >= AGENT_PREVIEW_ADMISSION_MS) {
        if (
          before === undefined &&
          this.#agents.size + this.#previews.size >= COLLABORATION_SOCKET_LIMIT
        )
          return { ok: false, error: { code: "room_full" } };
        const admission = await this.#admitMutation(authority);
        if (!admission.ok) {
          this.#releasePreview(key);
          await this.#publishPresence();
          return admission;
        }
        admittedAt = Date.now();
      } else if (Date.now() >= authority.deadlineAt) {
        this.#releasePreview(key);
        await this.#publishPresence();
        return accessRevoked();
      }
      // A late frame never brings a preview back after its edit started.
      if (this.#sockets.dropped || this.#agentEditing(activity.agent.sessionId))
        return { ok: true, value: null };
      this.#releasePreview(key);
      this.#releaseHeldAgent(activity.agent.sessionId);
      this.#previews.set(key, {
        activity,
        authority,
        admittedAt,
        timer: setTimeout(
          this.#previewExpired.bind(this, key, activity),
          AGENT_PREVIEW_LIFETIME_MS,
        ),
      });
      await this.#publishPresence();
      return { ok: true, value: null };
    } finally {
      await this.#sockets.releaseWork();
    }
  }

  /** The Session ended a preview without an edit: its model stream ended. */
  async endPreview(
    authority: CollaborationMutationAuthority,
    agentSessionId: string,
    operationId: string,
  ): Promise<void> {
    if (
      authority.origin.kind !== "session_turn" ||
      agentSessionId !== authority.origin.execution.sessionId
    )
      return;
    const key = JSON.stringify([agentSessionId, operationId]);
    if (!this.#previews.has(key)) return;
    this.#releasePreview(key);
    await this.#publishPresence();
  }

  #agentEditing(sessionId: string): boolean {
    for (const entry of this.#agents.values())
      if (entry.activity.agent.sessionId === sessionId) return true;
    return false;
  }

  #releasePreview(key: string): void {
    const preview = this.#previews.get(key);
    if (preview === undefined) return;
    clearTimeout(preview.timer);
    this.#previews.delete(key);
  }

  #releasePreviews(sessionId: string): void {
    for (const [key, preview] of [...this.#previews])
      if (preview.activity.agent.sessionId === sessionId)
        this.#releasePreview(key);
  }

  #previewExpired(key: string, activity: CollaborationAgentActivity): void {
    if (this.#previews.get(key)?.activity !== activity) return;
    this.#previews.delete(key);
    void this.#publishPresence();
  }

  /** A sync or an update of a socket, in the queue. */
  async #message(
    socket: WebSocket,
    message: DocumentClientMessage<Update, StateVector>,
  ): Promise<void> {
    const admission = await this.#sockets.captureScope();
    if (!admission.ok) {
      await this.#sockets.closeAll();
      return;
    }
    const scope = admission.value;
    const access = await this.#sockets.contentAccess(socket, scope);
    if (access === null) return;
    switch (message.kind) {
      case "sync_request":
        await this.#sync(socket, scope, access, message.stateVector);
        return;
      case "submit_update":
        await this.#submit(
          socket,
          scope,
          access,
          message.updateId,
          message.update,
        );
        return;
      default:
        return assertNever(message);
    }
  }

  async #sync(
    socket: WebSocket,
    scope: OrganisationExecutionScope,
    access: "read" | "edit",
    remoteStateVector: StateVector,
  ): Promise<void> {
    const stored = await this.#backing.readForSync(scope);
    if (!stored.ok) {
      this.#sockets.fail(socket, stored.error.code);
      return;
    }
    try {
      if (!(await isOrganisationExecutionActive(this.#storage.sql, scope))) {
        await this.#sockets.closeAll();
        return;
      }
      const attachment = this.#sockets.attachment(socket);
      if (attachment === null) return;
      const vector = stored.value.document.stateVector();
      const update = stored.value.document.syncUpdate(remoteStateVector);
      if (!vector.ok) {
        this.#sockets.fail(socket, vector.error.code);
        return;
      }
      if (!update.ok) {
        this.#sockets.fail(socket, update.error.code);
        return;
      }
      this.#send(socket, {
        kind: "sync_response",
        sessionId: attachment.sessionId,
        serverStateVector: vector.value,
        missingUpdate: update.value,
        metadata: stored.value.metadata,
        access,
      });
    } finally {
      stored.value.document.destroy();
    }
    await this.#sockets.refreshPresence("reuse");
  }

  async #submit(
    socket: WebSocket,
    scope: OrganisationExecutionScope,
    access: "read" | "edit",
    updateId: string,
    update: Update,
  ): Promise<void> {
    if (access !== "edit") {
      this.#sockets.fail(socket, this.#protocol.failureCodes.accessRevoked);
      return;
    }
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope))) {
      await this.#sockets.closeAll();
      return;
    }
    const attachment = this.#sockets.attachment(socket);
    if (attachment === null) return;
    const stored = this.#backing.readDocument();
    if (!stored.ok) {
      this.#sockets.fail(socket, stored.error.code);
      return;
    }
    let changed = false;
    try {
      const before = stored.value.state();
      if (!before.ok) {
        this.#sockets.fail(socket, before.error.code);
        return;
      }
      const applied = stored.value.apply(update);
      if (!applied.ok) {
        this.#sockets.fail(socket, applied.error.code);
        return;
      }
      const state = stored.value.state();
      if (!state.ok) {
        this.#sockets.fail(socket, state.error.code);
        return;
      }
      const encodedState = state.value.encode();
      changed = !sameBytes(before.value.encode(), encodedState);
      if (changed) {
        this.#storage.transactionSync(
          this.#backing.persist.bind(
            this.#backing,
            encodedState,
            attachment.userId,
          ),
        );
      }
    } finally {
      stored.value.destroy();
    }
    this.#send(socket, { kind: "update_accepted", updateId });
    if (changed) {
      await this.#broadcastUpdate(socket, update, scope);
    }
  }

  async #admitMutation(
    authority: CollaborationMutationAuthority,
  ): Promise<
    Result<
      null,
      Readonly<{ code: "access_revoked" | "organisation_placement_conflict" }>
    >
  > {
    const scope = authority.scope;
    if (
      scope.organisationId !== this.#organisationId ||
      !(await isOrganisationExecutionActive(this.#storage.sql, scope))
    ) {
      return placementConflict();
    }
    const members = await listOrganisationMembers({
      db: scope.database,
      organisationId: scope.organisationId,
    });
    let permitted = false;
    for (const member of members) {
      if (
        member.userId === authority.userId &&
        member.role !== "viewer" &&
        collaborationRequesterMatches(
          authority.origin,
          member.personId,
          member.userId,
        )
      ) {
        permitted = true;
      }
    }
    if (!permitted || Date.now() >= authority.deadlineAt) {
      return accessRevoked();
    }
    if (!(await authorizeCollaborationMutation(this.#env, authority)))
      return accessRevoked();
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return placementConflict();
    if (Date.now() >= authority.deadlineAt) return accessRevoked();
    return { ok: true, value: null };
  }

  async #mutate<Value, Error extends Readonly<{ code: string }>>(
    authority: CollaborationMutationAuthority,
    mutation: CollaborationMutation<Update, Value, Error>,
  ): Promise<
    Result<
      Value,
      | Error
      | Readonly<{
          code:
            | "access_revoked"
            | "organisation_placement_conflict"
            | "stored_access_ended";
        }>
    >
  > {
    const admitted = await this.#admitMutation(authority);
    if (!admitted.ok) return admitted;
    const scope = authority.scope;
    try {
      if (this.#agents.size > 0) {
        await this.#sockets.refreshPresence("reuse");
        if (!(await authorizeCollaborationMutation(this.#env, authority)))
          return accessRevoked();
        if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
          return placementConflict();
        if (Date.now() >= authority.deadlineAt) return accessRevoked();
      }
      const result = this.#storage.transactionSync(mutation);
      if (!result.ok) {
        return result;
      }
      if (result.value.update !== null) {
        await this.#broadcastUpdate(null, result.value.update, scope);
      }
      // The change is stored. An editor whose access ended meanwhile gets
      // no document content back, and a retry meets the admission above.
      if (
        !(await authorizeCollaborationMutation(this.#env, authority)) ||
        !(await isOrganisationExecutionActive(this.#storage.sql, scope)) ||
        Date.now() >= authority.deadlineAt
      )
        return { ok: false, error: { code: "stored_access_ended" } };
      return { ok: true, value: result.value.value };
    } finally {
      await this.#sockets.refreshPresence("reuse");
    }
  }

  async #broadcastUpdate(
    sender: WebSocket | null,
    update: Update,
    scope: OrganisationExecutionScope,
  ): Promise<void> {
    for (const peer of await this.#sockets.peers()) {
      if (peer.socket === sender) {
        continue;
      }
      const allowed = await this.#sockets.authorize(
        peer.socket,
        peer.attachment,
        scope,
      );
      if (!(await isOrganisationExecutionActive(this.#storage.sql, scope))) {
        await this.#sockets.closeAll();
        return;
      }
      if (!allowed.ok) {
        this.#sockets.refuse(peer.socket, allowed.error.code);
      } else {
        this.#send(peer.socket, { kind: "update_broadcast", update });
      }
    }
  }

  /** Drops the agents and the previews whose authority ended. */
  async #checkAgents(): Promise<void> {
    for (const [key, { authority }] of this.#agents) {
      if (
        Date.now() >= authority.deadlineAt ||
        !(await authorizeCollaborationMutation(this.#env, authority))
      ) {
        this.#agents.delete(key);
      }
    }
    for (const [key, { authority }] of [...this.#previews]) {
      if (
        Date.now() >= authority.deadlineAt ||
        !(await authorizeCollaborationMutation(this.#env, authority))
      )
        this.#releasePreview(key);
    }
  }

  /** The held labels and the previews: nobody sees them with no socket. */
  #releaseAgents(): void {
    for (const sessionId of [...this.#heldAgents.keys()])
      this.#releaseHeldAgent(sessionId);
    for (const key of [...this.#previews.keys()]) this.#releasePreview(key);
  }

  #holdAgent(activity: CollaborationAgentActivity): void {
    this.#releaseHeldAgent(activity.agent.sessionId);
    this.#heldAgents.set(activity.agent.sessionId, {
      activity,
      timer: setTimeout(
        this.#heldAgentExpired.bind(this, activity),
        AGENT_ACTIVITY_HOLD_MS,
      ),
    });
  }

  #releaseHeldAgent(sessionId: string): void {
    const held = this.#heldAgents.get(sessionId);
    if (held === undefined) return;
    clearTimeout(held.timer);
    this.#heldAgents.delete(sessionId);
  }

  #heldAgentExpired(activity: CollaborationAgentActivity): void {
    if (this.#heldAgents.get(activity.agent.sessionId)?.activity !== activity)
      return;
    this.#heldAgents.delete(activity.agent.sessionId);
    void this.#publishPresence();
  }

  /**
   * The agents that edit now, then the draft previews and the held labels
   * of the other agents.
   */
  #visibleAgents(): CollaborationAgentActivity[] {
    const visible = [...this.#agents.values()].map(agentOperationActivity);
    const editing = new Set(visible.map(agentSessionId));
    for (const preview of this.#previews.values())
      if (
        !editing.has(preview.activity.agent.sessionId) &&
        visible.length < COLLABORATION_SOCKET_LIMIT
      )
        visible.push(preview.activity);
    for (const preview of this.#previews.values())
      editing.add(preview.activity.agent.sessionId);
    for (const [sessionId, held] of this.#heldAgents)
      if (
        !editing.has(sessionId) &&
        visible.length < COLLABORATION_SOCKET_LIMIT
      )
        visible.push(held.activity);
    return visible;
  }

  /** Sends presence from the queue, after the work that it holds. */
  #publishPresence(): Promise<void> {
    return this.#sockets.enqueue(
      this.#sockets.publishPresence.bind(this.#sockets),
    );
  }

  #send(
    socket: WebSocket,
    message: CollaborationRoomServerMessage<
      Update,
      StateVector,
      Selection,
      Metadata,
      FailureCode
    >,
  ): void {
    this.#sockets.send(socket, this.#protocol.encodeServerMessage(message));
  }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index++) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

function collaborationRequesterMatches(
  origin: CollaborationMutationOrigin,
  personId: string,
  userId: UserId,
): boolean {
  if (origin.kind !== "session_turn") return true;
  const authority = origin.execution.requestAuthority;
  switch (authority.kind) {
    case "control":
      return (
        authority.userId === userId && authority.requesterPersonId === personId
      );
    case "direct_conversation":
    case "shared_conversation":
      return authority.requesterPersonId === personId;
    case "workflow":
    case "agent_mailbox":
    case "whatsapp_support":
      return false;
    default:
      return assertNever(authority);
  }
}

async function authorizeCollaborationMutation(
  env: Env,
  authority: CollaborationMutationAuthority,
): Promise<boolean> {
  switch (authority.origin.kind) {
    case "session_turn":
      return authorizeSessionTurnExecution(
        env.DB,
        authority.scope.database,
        authority.scope.organisationId,
        authority.origin.execution,
        authority.scope.accountAccess,
      );
    case "control_session":
      return (
        (await socketSessionMembership({
          env,
          scope: authority.scope,
          controlSessionId: authority.origin.controlSessionId,
          userId: authority.userId,
          action: "execute",
          requiredRole: "operator",
        })) !== null
      );
    case "operation":
      return isEditingMember(authority);
    default:
      return assertNever(authority.origin);
  }
}

/** The person of an operation is still a member who may edit. */
async function isEditingMember(
  authority: CollaborationMutationAuthority,
): Promise<boolean> {
  const members = await listOrganisationMembers({
    db: authority.scope.database,
    organisationId: authority.scope.organisationId,
  });
  return members.some(
    (member) =>
      member.userId === authority.userId && member.role !== "viewer",
  );
}

/**
 * The origins that show an agent in the room: the turn of that agent, and an
 * operation that an agent called. A page session shows a person only.
 */
function showsAgent(
  origin: CollaborationMutationOrigin,
  activity: CollaborationAgentActivity,
): boolean {
  switch (origin.kind) {
    case "session_turn":
      return activity.agent.sessionId === origin.execution.sessionId;
    case "operation":
      return origin.through === "agent";
    case "control_session":
      return false;
    default:
      return assertNever(origin);
  }
}

function agentOperationActivity(
  entry: ActiveAgentOperation,
): CollaborationAgentActivity {
  return entry.activity;
}

/** A held activity shows its action as done (Plan 40B phase 7). */
function appliedActivity(
  activity: CollaborationAgentActivity,
): CollaborationAgentActivity {
  return activity.action === undefined
    ? activity
    : { ...activity, action: { ...activity.action, state: "applied" } };
}

function agentSessionId(activity: CollaborationAgentActivity): string {
  return activity.agent.sessionId;
}
