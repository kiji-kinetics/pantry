import {
  assertNever,
  isNonNegativeInteger,
  isRecord,
} from "@kiji-kinetics/std";
import { createContinueSerialQueue } from "@kiji-kinetics/async-control/serial-queue";
import {
  COLLABORATION_POINTER_ANCHOR_QUERY,
  COLLABORATION_SIGNALS_QUERY,
  COLLABORATION_SOCKET_LIMIT,
  isCollaborationPointer,
  isCollaborationPresenceState,
  type CollaborationParticipant,
  type CollaborationPointer,
  type CollaborationPresenceState,
  type PresenceClientMessage,
} from "@kiji-kinetics/collaboration";
import type { AuthorizedOrganisationRequest } from "@kiji-kinetics/control/worker/authorization";
import type {
  ActiveOrganisationMembership,
  ControlRole,
} from "@kiji-kinetics/tenancy/data/control-plane";
import type { Env } from "@kiji-kinetics/kernel/env";
import {
  newRequestId,
  parseControlSessionId,
  type ControlSessionId,
  type OrganisationId,
} from "@kiji-kinetics/kernel/ids";
import { parseUserId, type UserId } from "@kiji-kinetics/control-api/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import type { Result } from "@kiji-kinetics/kernel/result";
import type { OrganisationExecutionScope } from "@kiji-kinetics/tenancy/organisation-execution-scope";
import { admitActorRecovery } from "@kiji-kinetics/actor-runtime/actors/actor-activation";
import {
  isOrganisationExecutionActive,
  organisationExecutionAdmissionOpen,
} from "@kiji-kinetics/actor-runtime/actors/actor-execution-quiescence";
import {
  SOCKET_MOVED,
  SOCKET_SILENCE_LIMIT_MS,
  acceptSocket,
  closeSocket,
  openSockets,
  socketLastSeenAt,
  socketRouteTag,
} from "@kiji-kinetics/actor-runtime/actors/hibernatable-sockets";
import { socketSessionAccess } from "@kiji-kinetics/agent/actors/socket-session-access";

export type CollaborationRoomKind =
  | "books"
  | "costs_sheet"
  | "email_draft"
  | "mail_reply_draft"
  | "menu_board"
  | "menu_draft"
  | "product_description"
  | "production_plan"
  | "recipe_sheet"
  | "workflow_canvas"
  | "workflow_draft";

export type CollaborationSocketRoute = Readonly<{
  kind: CollaborationRoomKind;
  key: string;
}>;

type RoomSocketAttachment<Selection> = Readonly<{
  route: CollaborationSocketRoute;
  sessionId: string;
  controlSessionId: ControlSessionId;
  userId: UserId;
  displayName: string;
  openedAccess: "read" | "edit";
  state: CollaborationPresenceState;
  selection: Selection | null;
  activeAt: number;
  pointer: CollaborationPointer | null;
  lastMessageAt: number;
  pointerAnchors: boolean;
  signals: boolean;
}>;

export type CollaborationSocketFeatures = Readonly<{
  pointerAnchors: boolean;
  signals: boolean;
}>;

export function collaborationSocketFeatures(
  request: Request,
): CollaborationSocketFeatures {
  const query = new URL(request.url).searchParams;
  return {
    pointerAnchors: query.get(COLLABORATION_POINTER_ANCHOR_QUERY) === "1",
    signals: query.get(COLLABORATION_SIGNALS_QUERY) === "1",
  };
}

export interface CollaborationSocketRoom {
  receive(socket: WebSocket, data: string | ArrayBuffer): void;
  closed(socket: WebSocket): void;
  sweep(): Promise<void>;
}

type RoomPeer<Selection> = Readonly<{
  socket: WebSocket;
  attachment: RoomSocketAttachment<Selection>;
}>;

type RoomAccess = Result<
  "read" | "edit",
  Readonly<{ code: "access_revoked" | "access_unavailable" }>
>;

export type CollaborationParticipantCheck = Readonly<{
  controlSessionId: ControlSessionId;
  membership: ActiveOrganisationMembership;
}>;

export type CollaborationParticipantAccess =
  "read" | "edit" | "refused" | "unavailable";

export const PRESENCE_ACCESS_REUSE_MS = 10_000;

type CheckedAccess = Readonly<{ access: "read" | "edit"; checkedAt: number }>;
type CheckedScope = Readonly<{
  scope: OrganisationExecutionScope;
  checkedAt: number;
}>;

export type RoomFailureCodes<FailureCode extends string> = Readonly<{
  invalidMessage: FailureCode;
  accessRevoked: FailureCode;
  storageUnavailable: FailureCode;
  roomFull: FailureCode;
}>;

type RoomSocketsInput<
  Selection,
  FailureCode extends string,
  Message,
> = Readonly<{
  ctx: DurableObjectState;
  env: Env;
  organisationId: OrganisationId;
  route: CollaborationSocketRoute;
  closeReason: string;
  onEmpty: () => void;
  frameLimit: number;
  failureCodes: RoomFailureCodes<FailureCode>;
  role?: ControlRole;
  parse(
    frame: string,
  ): Result<
    PresenceClientMessage<Selection> | Message,
    Readonly<{ code: FailureCode }>
  >;
  handle(socket: WebSocket, message: Message): Promise<void>;
  presenceFrame(
    participants: readonly CollaborationParticipant<Selection>[],
  ): string;
  failureFrame(code: FailureCode): string;
  participantAccess?(
    participant: CollaborationParticipantCheck,
    scope: OrganisationExecutionScope,
  ): Promise<CollaborationParticipantAccess>;
  beforePresence?(): Promise<void>;
  release?(): void;
}>;

function isPresenceMessage<Selection, Message>(
  message: PresenceClientMessage<Selection> | Message,
): message is PresenceClientMessage<Selection> {
  const kind = isRecord(message) ? message.kind : null;
  return kind === "pointer_update" || kind === "presence_update";
}

export class RoomSockets<Selection, FailureCode extends string, Message> {
  readonly #ctx: DurableObjectState;
  readonly #storage: DurableObjectStorage;
  readonly #env: Env;
  readonly #organisationId: OrganisationId;
  readonly #route: CollaborationSocketRoute;
  readonly #tag: Promise<string>;
  readonly #input: RoomSocketsInput<Selection, FailureCode, Message>;
  readonly #queue = createContinueSerialQueue();
  readonly #queued = new WeakMap<WebSocket, number>();
  readonly #checkedAccess = new WeakMap<WebSocket, CheckedAccess>();
  #checkedScope: CheckedScope | null = null;
  #presenceQueued = false;
  #pendingOpens = 0;
  #pendingWork = 0;
  #dropped = false;

  constructor(input: RoomSocketsInput<Selection, FailureCode, Message>) {
    this.#input = input;
    this.#ctx = input.ctx;
    this.#storage = input.ctx.storage;
    this.#env = input.env;
    this.#organisationId = input.organisationId;
    this.#route = input.route;
    this.#tag = socketRouteTag(input.route.kind, input.route.key);
  }

  get dropped(): boolean {
    return this.#dropped;
  }

  enqueue<T>(work: () => Promise<T>): Promise<T> {
    return this.#queue.enqueue(work);
  }

  open(
    authorized: AuthorizedOrganisationRequest,
    displayName: string,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures,
    initialize?: () => Promise<Result<null, Readonly<{ code: FailureCode }>>>,
  ): Promise<Response> {
    this.#pendingOpens++;
    return this.#queue
      .enqueue(
        this.#open.bind(
          this,
          authorized,
          displayName,
          scope,
          features,
          initialize,
        ),
      )
      .then(this.#opened.bind(this), this.#openFailed.bind(this));
  }

  receive(socket: WebSocket, data: string | ArrayBuffer): void {
    const limit = this.#input.frameLimit;
    if (
      typeof data !== "string" ||
      data.length > limit ||
      new TextEncoder().encode(data).byteLength > limit
    ) {
      this.malformed(socket, "frame_size");
      return;
    }
    const parsed = this.#input.parse(data);
    if (!parsed.ok) {
      this.malformed(socket, "frame_shape", parsed.error.code);
      return;
    }
    const message = parsed.value;
    if (isPresenceMessage(message)) {
      this.#notePresence(socket, message);
      return;
    }
    const queued = (this.#queued.get(socket) ?? 0) + 1;
    if (queued > 8) {
      this.malformed(socket, "queue_limit");
      return;
    }
    this.#queued.set(socket, queued);
    void this.#queue
      .enqueue(this.#message.bind(this, socket, message))
      .catch(this.#unexpected.bind(this, socket));
  }

  async #message(socket: WebSocket, message: Message): Promise<void> {
    this.#queued.set(socket, Math.max(0, (this.#queued.get(socket) ?? 1) - 1));
    const current = this.attachment(socket);
    if (current === null) return;
    if (!this.#write(socket, { ...current, lastMessageAt: Date.now() })) return;
    await this.#input.handle(socket, message);
  }

  #notePresence(
    socket: WebSocket,
    message: PresenceClientMessage<Selection>,
  ): void {
    const current = this.attachment(socket);
    if (current === null) return;
    const now = Date.now();
    let next: RoomSocketAttachment<Selection>;
    if (message.kind === "pointer_update") {
      next = {
        ...current,
        lastMessageAt: now,
        pointer:
          message.position === null
            ? null
            : message.anchor === undefined
              ? { position: message.position, updatedAt: now }
              : {
                  position: message.position,
                  updatedAt: now,
                  anchor: message.anchor,
                },
      };
    } else {
      const state = current.openedAccess === "read" ? "viewing" : message.state;
      const changed =
        current.state !== message.state ||
        JSON.stringify(current.selection) !== JSON.stringify(message.selection);
      next = {
        ...current,
        lastMessageAt: now,
        activeAt: changed ? now : current.activeAt,
        state,
        selection: state === "editing" ? message.selection : null,
      };
    }
    if (!this.#write(socket, next) || this.#presenceQueued) return;
    this.#presenceQueued = true;
    void this.#queue
      .enqueue(this.#queuedPresence.bind(this))
      .catch(this.#ignore.bind(this));
  }

  async #queuedPresence(): Promise<void> {
    this.#presenceQueued = false;
    if (!this.#dropped) await this.refreshPresence("reuse");
  }

  closed(socket: WebSocket): void {
    this.#queued.delete(socket);
    void this.#queue
      .enqueue(this.#afterClose.bind(this))
      .catch(this.#ignore.bind(this));
  }

  sweep(): Promise<void> {
    return this.#queue.enqueue(this.#sweep.bind(this));
  }

  async #sweep(): Promise<void> {
    if (!this.#dropped) await this.refreshPresence("live");
  }

  end(code: FailureCode): Promise<void> {
    return this.#queue.enqueue(this.#end.bind(this, code));
  }

  async #end(code: FailureCode): Promise<void> {
    for (const peer of await this.peers()) this.fail(peer.socket, code);
  }

  holdWork(): void {
    this.#pendingWork++;
  }

  async releaseWork(): Promise<void> {
    this.#pendingWork--;
    this.#cleanup((await this.peers()).length);
  }

  signal(frames: readonly string[], announced = false): Promise<void> {
    this.holdWork();
    return this.enqueue(this.#signal.bind(this, frames, announced)).finally(
      this.releaseWork.bind(this),
    );
  }

  async #signal(frames: readonly string[], announced: boolean): Promise<void> {
    if (this.#dropped) return;
    const admission = await this.presenceScope();
    if (!admission.ok) {
      await this.closeAll();
      return;
    }
    const allowed: WebSocket[] = [];
    for (const peer of await this.peers()) {
      if (announced && !peer.attachment.signals) continue;
      const access = await this.presenceAccess(peer, admission.value);
      if (!access.ok) this.refuse(peer.socket, access.error.code);
      else allowed.push(peer.socket);
    }
    if (!(await this.placementActive(admission.value))) {
      await this.closeAll();
      return;
    }
    for (const socket of allowed)
      for (const frame of frames) this.send(socket, frame);
  }

  async #open(
    authorized: AuthorizedOrganisationRequest,
    displayName: string,
    scope: OrganisationExecutionScope,
    features: CollaborationSocketFeatures,
    initialize:
      | (() => Promise<Result<null, Readonly<{ code: FailureCode }>>>)
      | undefined,
  ): Promise<Response> {
    const codes = this.#input.failureCodes;
    if (
      scope.organisationId !== this.#organisationId ||
      !(await isOrganisationExecutionActive(this.#storage.sql, scope))
    )
      return this.rejectedSocket(codes.accessRevoked);
    const tag = await this.#tag;
    if (openSockets(this.#ctx, tag).length >= COLLABORATION_SOCKET_LIMIT) {
      return this.rejectedSocket(codes.roomFull);
    }
    const initialized = (await initialize?.()) ?? { ok: true, value: null };
    if (!initialized.ok) {
      return this.rejectedSocket(initialized.error.code);
    }
    const featureAccess = await this.#participantAccess(
      {
        controlSessionId: authorized.authenticated.session.controlSessionId,
        membership: authorized.membership,
      },
      scope,
    );
    if (!featureAccess.ok)
      return this.rejectedSocket(
        featureAccess.error.code === "access_unavailable"
          ? codes.storageUnavailable
          : codes.accessRevoked,
      );
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope)))
      return this.rejectedSocket(codes.accessRevoked);
    const attachment: RoomSocketAttachment<Selection> = {
      route: this.#route,
      sessionId: crypto.randomUUID(),
      controlSessionId: authorized.authenticated.session.controlSessionId,
      userId: authorized.authenticated.session.userId,
      displayName,
      openedAccess: featureAccess.value,
      state: "viewing",
      selection: null,
      activeAt: 0,
      pointer: null,
      lastMessageAt: Date.now(),
      pointerAnchors: features.pointerAnchors,
      signals: features.signals,
    };
    return (
      acceptSocket(
        this.#ctx,
        [tag, roomKindTag(this.#route.kind)],
        attachment,
      ) ?? this.rejectedSocket(codes.invalidMessage)
    );
  }

  async contentAccess(
    socket: WebSocket,
    scope: OrganisationExecutionScope,
  ): Promise<"read" | "edit" | null> {
    const attachment = this.attachment(socket);
    if (attachment === null) return null;
    const access = await this.authorize(socket, attachment, scope);
    if (!(await isOrganisationExecutionActive(this.#storage.sql, scope))) {
      await this.closeAll();
      return null;
    }
    if (!access.ok) {
      this.refuse(socket, access.error.code);
      return null;
    }
    return access.value;
  }

  async authorize(
    socket: WebSocket,
    attachment: RoomSocketAttachment<Selection>,
    scope: OrganisationExecutionScope,
  ): Promise<RoomAccess> {
    const access = await this.#liveAccess(attachment, scope);
    if (access.ok)
      this.#checkedAccess.set(socket, {
        access: access.value,
        checkedAt: Date.now(),
      });
    else this.#checkedAccess.delete(socket);
    return access;
  }

  async presenceAccess(
    peer: RoomPeer<Selection>,
    scope: OrganisationExecutionScope,
  ): Promise<RoomAccess> {
    const checked = this.#checkedAccess.get(peer.socket);
    if (
      checked !== undefined &&
      Date.now() - checked.checkedAt < PRESENCE_ACCESS_REUSE_MS
    )
      return { ok: true, value: checked.access };
    return this.authorize(peer.socket, peer.attachment, scope);
  }

  async #liveAccess(
    attachment: RoomSocketAttachment<Selection>,
    scope: OrganisationExecutionScope,
  ): Promise<RoomAccess> {
    if (scope.organisationId !== this.#organisationId) return accessRevoked();
    const checked = await socketSessionAccess({
      env: this.#env,
      scope,
      controlSessionId: attachment.controlSessionId,
      userId: attachment.userId,
      action: "disclose",
      requiredRole: this.#input.role ?? "viewer",
    });
    if (checked.kind === "unavailable")
      return { ok: false, error: { code: "access_unavailable" } };
    if (checked.kind === "refused") return accessRevoked();
    const featureAccess = await this.#participantAccess(
      {
        controlSessionId: attachment.controlSessionId,
        membership: checked.membership,
      },
      scope,
    );
    if (!featureAccess.ok) return featureAccess;
    const access = featureAccess.value;
    if (attachment.openedAccess === "edit" && access === "read") {
      return accessRevoked();
    }
    return { ok: true, value: access };
  }

  async #participantAccess(
    participant: CollaborationParticipantCheck,
    scope: OrganisationExecutionScope,
  ): Promise<RoomAccess> {
    const roleAccess =
      participant.membership.role === "viewer" ? "read" : "edit";
    const check = this.#input.participantAccess;
    if (check === undefined) return { ok: true, value: roleAccess };
    const checked = await check(participant, scope);
    switch (checked) {
      case "refused":
        return accessRevoked();
      case "unavailable":
        return { ok: false, error: { code: "access_unavailable" } };
      case "read":
        return { ok: true, value: "read" };
      case "edit":
        return { ok: true, value: roleAccess };
      default:
        return assertNever(checked);
    }
  }

  async #afterClose(): Promise<void> {
    if ((await this.peers()).length > 0) await this.refreshPresence("reuse");
    this.#cleanup((await this.peers()).length);
  }

  async refreshPresence(checks: "live" | "reuse"): Promise<void> {
    const reused = checks === "reuse" ? this.#recentScope() : null;
    const admission: Result<
      OrganisationExecutionScope,
      Readonly<{ code: "organisation_placement_conflict" }>
    > = reused === null
      ? await this.captureScope()
      : { ok: true, value: reused };
    if (!admission.ok) {
      await this.closeAll();
      return;
    }
    await this.#input.beforePresence?.();
    const now = Date.now();
    for (const peer of await this.peers()) {
      if (
        now -
          socketLastSeenAt(
            this.#ctx,
            peer.socket,
            peer.attachment.lastMessageAt,
          ) >
        SOCKET_SILENCE_LIMIT_MS
      ) {
        this.#close(peer.socket);
      } else {
        const access =
          checks === "live"
            ? await this.authorize(
                peer.socket,
                peer.attachment,
                admission.value,
              )
            : await this.presenceAccess(peer, admission.value);
        if (!access.ok) this.refuse(peer.socket, access.error.code);
      }
    }
    if (
      reused === null
        ? !(await isOrganisationExecutionActive(
            this.#storage.sql,
            admission.value,
          ))
        : !organisationExecutionAdmissionOpen(this.#storage.sql)
    ) {
      await this.closeAll();
      return;
    }
    await this.publishPresence();
  }

  async publishPresence(): Promise<void> {
    const peers = await this.peers();
    const participants: CollaborationParticipant<Selection>[] = [];
    const withoutAnchors: CollaborationParticipant<Selection>[] = [];
    for (const peer of peers) {
      const participant: CollaborationParticipant<Selection> = {
        sessionId: peer.attachment.sessionId,
        userId: peer.attachment.userId,
        displayName: peer.attachment.displayName,
        state: peer.attachment.state,
        selection: peer.attachment.selection,
        activeAt: peer.attachment.activeAt,
        pointer: peer.attachment.pointer,
      };
      participants.push(participant);
      withoutAnchors.push(
        participant.pointer?.anchor === undefined
          ? participant
          : { ...participant, pointer: null },
      );
    }
    let full: string | null = null;
    let old: string | null = null;
    for (const peer of peers) {
      if (peer.attachment.pointerAnchors)
        this.send(
          peer.socket,
          (full ??= this.#input.presenceFrame(participants)),
        );
      else
        this.send(
          peer.socket,
          (old ??= this.#input.presenceFrame(withoutAnchors)),
        );
    }
  }

  async captureScope(): Promise<
    Result<
      OrganisationExecutionScope,
      Readonly<{ code: "organisation_placement_conflict" }>
    >
  > {
    const admission = await admitActorRecovery(this.#env, this.#storage);
    if (
      admission.kind !== "admitted" ||
      admission.scope.organisationId !== this.#organisationId ||
      !(await isOrganisationExecutionActive(this.#storage.sql, admission.scope))
    ) {
      this.#checkedScope = null;
      return placementConflict();
    }
    this.#checkedScope = { scope: admission.scope, checkedAt: Date.now() };
    return { ok: true, value: admission.scope };
  }

  #recentScope(): OrganisationExecutionScope | null {
    const checked = this.#checkedScope;
    return checked !== null &&
      Date.now() - checked.checkedAt < PRESENCE_ACCESS_REUSE_MS &&
      organisationExecutionAdmissionOpen(this.#storage.sql)
      ? checked.scope
      : null;
  }

  placementActive(scope: OrganisationExecutionScope): Promise<boolean> {
    return isOrganisationExecutionActive(this.#storage.sql, scope);
  }

  presenceScope(): Promise<
    Result<
      OrganisationExecutionScope,
      Readonly<{ code: "organisation_placement_conflict" }>
    >
  > {
    const reused = this.#recentScope();
    return reused === null
      ? this.captureScope()
      : Promise.resolve({ ok: true, value: reused });
  }

  async peers(): Promise<RoomPeer<Selection>[]> {
    const peers: RoomPeer<Selection>[] = [];
    for (const socket of openSockets(this.#ctx, await this.#tag)) {
      const attachment = this.attachment(socket);
      if (attachment !== null) peers.push({ socket, attachment });
    }
    return peers;
  }

  attachment(socket: WebSocket): RoomSocketAttachment<Selection> | null {
    if (socket.readyState !== WebSocket.OPEN) return null;
    const attachment = parseSocketAttachment<Selection>(
      socket.deserializeAttachment(),
    );
    if (
      attachment === null ||
      attachment.route.kind !== this.#route.kind ||
      attachment.route.key !== this.#route.key
    ) {
      this.#close(socket);
      return null;
    }
    return attachment;
  }

  #write(
    socket: WebSocket,
    attachment: RoomSocketAttachment<Selection>,
  ): boolean {
    try {
      socket.serializeAttachment(attachment);
      return true;
    } catch {
      this.malformed(socket, "attachment_write");
      return false;
    }
  }

  send(socket: WebSocket, frame: string): void {
    try {
      socket.send(frame);
    } catch {
      this.#close(socket);
    }
  }

  fail(socket: WebSocket, code: FailureCode): void {
    this.send(socket, this.#input.failureFrame(code));
    this.#close(socket);
  }

  malformed(
    socket: WebSocket,
    reason: "frame_size" | "queue_limit" | "frame_shape" | "attachment_write",
    code: FailureCode = this.#input.failureCodes.invalidMessage,
  ): void {
    traceWarn("collaboration.socket_refused", {
      requestId: newRequestId(),
      room: this.#route.kind,
      reason,
      code,
    });
    this.fail(socket, code);
  }

  #unexpected(socket: WebSocket): void {
    this.fail(socket, this.#input.failureCodes.storageUnavailable);
  }

  #ignore(): void {}

  refuse(
    socket: WebSocket,
    code: "access_revoked" | "access_unavailable",
  ): void {
    if (code === "access_unavailable") this.#close(socket);
    else this.fail(socket, this.#input.failureCodes.accessRevoked);
  }

  #close(socket: WebSocket): void {
    this.#queued.delete(socket);
    closeSocket(socket, 1000, this.#input.closeReason);
  }

  async closeAll(): Promise<void> {
    this.#input.release?.();
    for (const peer of await this.peers()) {
      this.#queued.delete(peer.socket);
      closeSocket(peer.socket, SOCKET_MOVED.code, SOCKET_MOVED.reason);
    }
  }

  async #opened(response: Response): Promise<Response> {
    this.#pendingOpens--;
    this.#cleanup((await this.peers()).length);
    return response;
  }

  async #openFailed(): Promise<Response> {
    this.#pendingOpens--;
    this.#cleanup((await this.peers()).length);
    return this.rejectedSocket(this.#input.failureCodes.storageUnavailable);
  }

  #cleanup(openPeers: number): void {
    if (
      !this.#dropped &&
      openPeers === 0 &&
      this.#pendingOpens === 0 &&
      this.#pendingWork === 0
    ) {
      this.#input.release?.();
      this.#dropped = true;
      this.#input.onEmpty();
    }
  }

  rejectedSocket(code: FailureCode): Response {
    const pair = new WebSocketPair();
    pair[1].accept();
    pair[1].send(this.#input.failureFrame(code));
    pair[1].close(1000, this.#input.closeReason);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
}

const ROOM_KINDS: ReadonlySet<string> = new Set<CollaborationRoomKind>([
  "books",
  "costs_sheet",
  "email_draft",
  "mail_reply_draft",
  "menu_board",
  "menu_draft",
  "product_description",
  "production_plan",
  "recipe_sheet",
  "workflow_canvas",
  "workflow_draft",
]);

export function collaborationSocketRoute(
  value: unknown,
): CollaborationSocketRoute | null {
  if (
    !isRecord(value) ||
    !isRecord(value.route) ||
    typeof value.route.kind !== "string" ||
    !ROOM_KINDS.has(value.route.kind) ||
    typeof value.route.key !== "string"
  )
    return null;
  return {
    kind: value.route.kind as CollaborationRoomKind,
    key: value.route.key,
  };
}

export type CollaborationRoomSocket = Readonly<{
  socket: WebSocket;
  key: string;
  userId: UserId;
}>;

function roomKindTag(kind: CollaborationRoomKind): string {
  return `room-kind:${kind}`;
}

export function openRoomSockets(
  ctx: DurableObjectState,
  kind: CollaborationRoomKind,
): CollaborationRoomSocket[] {
  const sockets: CollaborationRoomSocket[] = [];
  for (const socket of openSockets(ctx, roomKindTag(kind))) {
    const attachment = parseSocketAttachment(socket.deserializeAttachment());
    if (attachment?.route.kind === kind)
      sockets.push({
        socket,
        key: attachment.route.key,
        userId: attachment.userId,
      });
  }
  return sockets;
}

function parseSocketAttachment<Selection>(
  value: unknown,
): RoomSocketAttachment<Selection> | null {
  const route = collaborationSocketRoute(value);
  if (route === null || !isRecord(value)) return null;
  const controlSessionId =
    typeof value.controlSessionId === "string"
      ? parseControlSessionId(value.controlSessionId)
      : null;
  const userId =
    typeof value.userId === "string" ? parseUserId(value.userId) : null;
  if (
    controlSessionId === null ||
    !controlSessionId.ok ||
    userId === null ||
    !userId.ok ||
    typeof value.sessionId !== "string" ||
    typeof value.displayName !== "string" ||
    (value.openedAccess !== "read" && value.openedAccess !== "edit") ||
    !isCollaborationPresenceState(value.state) ||
    !isNonNegativeInteger(value.activeAt) ||
    !isCollaborationPointer(value.pointer) ||
    !isNonNegativeInteger(value.lastMessageAt)
  )
    return null;
  return {
    route,
    sessionId: value.sessionId,
    controlSessionId: controlSessionId.value,
    userId: userId.value,
    displayName: value.displayName,
    openedAccess: value.openedAccess,
    state: value.state,
    selection: (value.selection ?? null) as Selection | null,
    activeAt: value.activeAt,
    pointer: value.pointer,
    lastMessageAt: value.lastMessageAt,
    pointerAnchors: value.pointerAnchors === true,
    signals: value.signals === true,
  };
}

export function accessRevoked(): Result<
  never,
  Readonly<{ code: "access_revoked" }>
> {
  return { ok: false, error: { code: "access_revoked" } };
}

export function placementConflict(): Result<
  never,
  Readonly<{ code: "organisation_placement_conflict" }>
> {
  return { ok: false, error: { code: "organisation_placement_conflict" } };
}
