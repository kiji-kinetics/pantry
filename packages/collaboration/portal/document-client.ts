import type {
  CollaborationAgentActivity,
  CollaborationParticipant,
  PresenceClientMessage,
  SyncClientMessage,
} from "@kiji-kinetics/collaboration";
import { assertNever, backoffDelay } from "@kiji-kinetics/std";
import {
  PointerTracker,
  withSocketFeatures,
  type PointerAnchorFinder,
  type TrackedPointer,
} from "./pointer-tracker";
import { SocketLiveness } from "./socket-liveness";

/**
 * The Portal's side of a shared document room (Plan 92). `DocumentSocket`
 * keeps one room's socket open. `DocumentClient` adds the acknowledged update
 * flow of the menu, board, costs, plan and text drafts: each edit applies to
 * the local replica at once, goes to the room one at a time, and waits for
 * the room's receipt before the next.
 */

export type Result<T, Code extends string> =
  | Readonly<{ ok: true; value: T; error?: never }>
  | Readonly<{ ok: false; error: Readonly<{ code: Code }>; value?: never }>;

type Connection<Failure> =
  | Readonly<{
      kind: "connecting" | "awaiting_sync" | "syncing" | "connected";
      socket: WebSocket;
    }>
  | Readonly<{ kind: "reconnecting"; timer: ReturnType<typeof setTimeout> }>
  | Readonly<{ kind: "failed"; failure: Failure }>
  | Readonly<{ kind: "closed" }>;

export type DocumentConnection = Connection<unknown>["kind"];

type SocketEvents = Readonly<{
  /** A new socket is connecting. */
  connecting(): void;
  /** The socket opened, or the handshake restarts on it: ask for the document. */
  opened(): void;
  /** A frame from the room other than a pong. */
  received(frame: unknown): void;
  /** The socket closed; a new one connects after the backoff. */
  closed(): void;
}>;

/**
 * One document room's socket. It pings the room, and after a lost socket it
 * connects again after 2, 4, 8, then 10 s, until a sync restarts the backoff.
 */
/**
 * The socket of a room, the tracker of the person's pointer on the surface
 * and the people of the room, for a client of any room. With
 * `pointerAnchor`, the socket tells the room that the page reads a pointer
 * that names an element; with `signals`, that it reads the signals of its
 * protocol.
 */
export class RoomPresence<Failure, Selection, Message> {
  readonly socket: DocumentSocket<Failure, Message>;
  readonly pointer: PointerTracker;
  #participants: readonly CollaborationParticipant<Selection>[] = [];
  // When this page received the pointer of each session, and the room's
  // stamp of it: the clock of the room and of this browser can differ.
  #received = new Map<string, Readonly<{ stamp: number; at: number }>>();
  /** The session of this page in the room, once the room answered. */
  sessionId: string | null = null;
  readonly #live: () => boolean;
  readonly #frame: (pointer: PresenceClientMessage<Selection>) => Message;

  constructor(
    config: Readonly<{
      url: string;
      surface: HTMLElement;
      pointerAnchor?: PointerAnchorFinder;
      signals?: boolean;
    }>,
    encode: (message: Message) => string,
    events: SocketEvents,
    pointer: Readonly<{
      /** The room takes a pointer now. */
      live(): boolean;
      frame(pointer: PresenceClientMessage<Selection>): Message;
    }>,
  ) {
    this.#live = pointer.live;
    this.#frame = pointer.frame;
    this.socket = new DocumentSocket(
      withSocketFeatures(config.url, {
        pointerAnchors: config.pointerAnchor !== undefined,
        signals: config.signals === true,
      }),
      encode,
      events,
    );
    this.pointer = new PointerTracker({
      surface: config.surface,
      anchor: config.pointerAnchor,
      hasCompany: this.#hasCompany.bind(this),
      send: this.#sendPointer.bind(this),
    });
  }

  /** The people of the room, from its last presence frame. */
  get participants(): readonly CollaborationParticipant<Selection>[] {
    return this.#participants;
  }

  /**
   * A presence frame of the room. A pointer's `updatedAt` becomes the time
   * when this page received that pointer, so that its age counts on this
   * browser's clock: a clock that is fast or slow against the room's still
   * shows a pointer for 5 s after its last move.
   */
  set participants(next: readonly CollaborationParticipant<Selection>[]) {
    const now = Date.now();
    const received = new Map<string, Readonly<{ stamp: number; at: number }>>();
    this.#participants = next.map((participant) => {
      const pointer = participant.pointer;
      if (pointer === null) return participant;
      const known = this.#received.get(participant.sessionId);
      const at =
        known !== undefined && known.stamp === pointer.updatedAt
          ? known.at
          : now;
      received.set(participant.sessionId, { stamp: pointer.updatedAt, at });
      return { ...participant, pointer: { ...pointer, updatedAt: at } };
    });
    this.#received = received;
  }

  /** The people as the page shows them. */
  view(): DocumentParticipant<Selection>[] {
    const sessionId = this.sessionId;
    return this.participants.map(
      (participant): DocumentParticipant<Selection> => ({
        ...participant,
        isSelf: participant.sessionId === sessionId,
      }),
    );
  }

  /** The socket closed: nobody shows until the room answers again. */
  lost(): void {
    this.pointer.lost();
    this.participants = [];
  }

  #hasCompany(): boolean {
    const sessionId = this.sessionId;
    return this.participants.some(
      (participant) => participant.sessionId !== sessionId,
    );
  }

  #sendPointer(pointer: TrackedPointer | null): boolean {
    if (!this.#live()) return false;
    this.socket.send(
      this.#frame(
        pointer === null
          ? { kind: "pointer_update", position: null }
          : { kind: "pointer_update", ...pointer },
      ),
    );
    return true;
  }
}

export class DocumentSocket<Failure, Message> {
  readonly #url: string;
  readonly #encode: (message: Message) => string;
  readonly #events: SocketEvents;
  #connection: Connection<Failure> = { kind: "closed" };
  #liveness: SocketLiveness | null = null;
  #attempts = 0;

  constructor(
    url: string,
    encode: (message: Message) => string,
    events: SocketEvents,
  ) {
    this.#url = url;
    this.#encode = encode;
    this.#events = events;
  }

  get kind(): DocumentConnection {
    return this.#connection.kind;
  }

  /** What ended the connection, or null while it runs. */
  get failure(): Failure | null {
    return this.#connection.kind === "failed" ? this.#connection.failure : null;
  }

  hasSocket(): boolean {
    return socketOf(this.#connection) !== null;
  }

  isOpen(): boolean {
    return socketOf(this.#connection)?.readyState === WebSocket.OPEN;
  }

  connect(): void {
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.#url);
    } catch {
      this.#connection = {
        kind: "reconnecting",
        timer: setTimeout(this.connect.bind(this), 1_000),
      };
      this.#events.connecting();
      return;
    }
    this.#connection = { kind: "connecting", socket };
    socket.addEventListener("open", this.#opened.bind(this, socket));
    socket.addEventListener("message", this.#received.bind(this, socket));
    socket.addEventListener("close", this.#lost.bind(this, socket));
    socket.addEventListener("error", this.#lost.bind(this, socket));
    this.#events.connecting();
  }

  /** Moves the open socket to the next step of the sync. */
  mark(kind: "awaiting_sync" | "syncing" | "connected"): void {
    const socket = socketOf(this.#connection);
    if (socket !== null) {
      this.#connection = { kind, socket };
    }
  }

  /** Runs the open handshake again on the open socket. */
  reopen(): void {
    const socket = socketOf(this.#connection);
    if (socket !== null) {
      this.#opened(socket);
    }
  }

  /** The room answered: the next lost socket waits the shortest time. */
  resetBackoff(): void {
    this.#attempts = 0;
  }

  send(message: Message): void {
    const socket = socketOf(this.#connection);
    if (socket === null || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      socket.send(this.#encode(message));
    } catch {
      this.#lost(socket);
    }
  }

  /** Drops the open socket and connects again after the backoff. */
  reconnect(): void {
    const socket = socketOf(this.#connection);
    if (socket !== null) {
      this.#lost(socket);
    }
  }

  fail(failure: Failure): void {
    const previous = this.#connection;
    this.#connection = { kind: "failed", failure };
    this.#stopLiveness();
    if (previous.kind === "reconnecting") {
      clearTimeout(previous.timer);
    } else {
      socketOf(previous)?.close();
    }
  }

  close(): void {
    const previous = this.#connection;
    this.#connection = { kind: "closed" };
    if (previous.kind === "reconnecting") {
      clearTimeout(previous.timer);
    } else {
      socketOf(previous)?.close();
    }
    this.#stopLiveness();
  }

  #opened(socket: WebSocket): void {
    if (socketOf(this.#connection) !== socket) {
      return;
    }
    this.#connection = { kind: "awaiting_sync", socket };
    this.#stopLiveness();
    this.#liveness = new SocketLiveness(socket, this.#lost.bind(this, socket));
    this.#events.opened();
  }

  #received(socket: WebSocket, event: MessageEvent): void {
    if (socketOf(this.#connection) !== socket) {
      return;
    }
    if (this.#liveness?.received(event.data) === true) {
      return;
    }
    this.#events.received(event.data);
  }

  #lost(socket: WebSocket): void {
    if (socketOf(this.#connection) !== socket) {
      return;
    }
    this.#stopLiveness();
    this.#attempts = Math.min(this.#attempts + 1, 4);
    this.#connection = {
      kind: "reconnecting",
      timer: setTimeout(
        this.connect.bind(this),
        backoffDelay(this.#attempts, 1_000, 10_000),
      ),
    };
    socket.close();
    this.#events.closed();
  }

  #stopLiveness(): void {
    this.#liveness?.stop();
    this.#liveness = null;
  }
}

/** A participant of the room, marked when it is this page's own session. */
export type DocumentParticipant<Selection> =
  CollaborationParticipant<Selection> & Readonly<{ isSelf: boolean }>;

/** The replica operations of the sync. Each CRDT document class has them. */
export type DocumentReplica<
  Update,
  StateVector,
  Code extends string,
> = Readonly<{
  stateVector(): Result<StateVector, Code>;
  syncUpdate(stateVector: StateVector): Result<Update, Code>;
  apply(update: Update): Result<unknown, Code>;
  destroy(): void;
}>;

/** A sync response; `Room` holds the fields that the room adds to it. */
type SyncResponse<StateVector, Update, Room> = Readonly<{
  kind: "sync_response";
  serverStateVector: StateVector;
  missingUpdate: Update;
  access: "read" | "edit";
  sessionId: string;
}> &
  Room;

type ServerMessage<Selection, StateVector, Update, Code extends string, Room> =
  | SyncResponse<StateVector, Update, Room>
  | Readonly<{ kind: "update_accepted"; updateId: string }>
  | Readonly<{ kind: "update_broadcast"; update: Update }>
  | Readonly<{
      kind: "presence_changed";
      agents: readonly CollaborationAgentActivity[];
      participants: readonly CollaborationParticipant<Selection>[];
    }>
  | Readonly<{ kind: "failure"; code: Code }>;

/** A server kind with no fields that the protocol of a room adds. */
type SignalMessage<Signal extends string> = Readonly<{ kind: Signal }>;

/** The kinds of the sync itself; a parsed frame of another kind is a signal. */
const SYNC_KINDS: ReadonlySet<string> = new Set([
  "sync_response",
  "update_accepted",
  "update_broadcast",
  "presence_changed",
  "failure",
]);

function isSignal<Signal extends string>(
  message: Readonly<{ kind: string }>,
): message is SignalMessage<Signal> {
  return !SYNC_KINDS.has(message.kind);
}

type Pending<StateVector> =
  | Readonly<{ kind: "idle" }>
  | Readonly<{
      kind: "sync" | "edit";
      updateId: string;
      revision: number;
      stateVector: StateVector;
    }>;

/** What a page shows of its replica and the room. */
export type DocumentState<Replica, Selection, Code extends string> = Readonly<{
  replica: Replica;
  connection: Exclude<DocumentConnection, "closed">;
  access: "read" | "edit";
  participants: readonly DocumentParticipant<Selection>[];
  agents: readonly CollaborationAgentActivity[];
  /** No update waits for a receipt, and the room holds every local edit. */
  settled: boolean;
}> &
  (
    | Readonly<{ status: "connecting" | "syncing" | "synced" | "reconnecting" }>
    | Readonly<{ status: "failed"; code: Code }>
  );

type DocumentClientConfig<
  Replica,
  Update,
  StateVector,
  Selection,
  Code extends string,
  Room,
  Signal extends string,
> = Readonly<{
  url: string;
  /** Pointer positions go to the room as fractions of this element. */
  surface: HTMLElement;
  /**
   * Finds the named element under the pointer, such as a sheet cell. A page
   * that gives it also reads a pointer with an anchor, and says so to the
   * room in its socket URL.
   */
  pointerAnchor?: PointerAnchorFinder;
  create(): Replica;
  /**
   * `Room` is not inferred from here: a parser returns the whole message
   * union, which would become `Room`. It comes from the client's own type.
   */
  parse(
    frame: unknown,
  ): Result<
    | ServerMessage<Selection, StateVector, Update, Code, NoInfer<Room>>
    | SignalMessage<NoInfer<Signal>>,
    Code
  >;
  encode(message: SyncClientMessage<Selection, StateVector, Update>): string;
  invalidMessage: Code;
  /** Local edit refusals that keep the connection: the view shows again. */
  ignoredEditFailures?: readonly Code[];
  /**
   * Retries a recoverable failure as a reconnect, up to `limit` times in a
   * row. With it, the backoff restarts when the room accepts the sync, not
   * at the sync response.
   */
  retry?: Readonly<{ limit: number; recovery(code: Code): "retry" | "none" }>;
  /** Keeps the agents' activity while the socket reconnects. */
  keepAgents?: boolean;
  /** Typed text that the replica does not hold yet. */
  unsavedInput?(): boolean;
  /**
   * The document generation that a sync response names. When it changes,
   * the room replaced the document: this replica's history must not merge
   * into the new one, so the replica starts again from the room's copy.
   */
  generation?(message: SyncResponse<StateVector, Update, Room>): number;
  /** This page's selection, sent as its presence after each sync. */
  presence(): Selection | null;
  /** Runs before the sync response applies. False ends the response here. */
  syncResponse?(message: SyncResponse<StateVector, Update, Room>): boolean;
  /** The sync response's missing update applied to the replica. */
  synced?(message: SyncResponse<StateVector, Update, Room>): void;
  /** A collaborator's update applied to the replica. */
  updated?(): void;
  /** The socket closed, or the connection failed. */
  lost?(): void;
  /**
   * A signal of the protocol: a frame with no content, such as `changed`.
   * The page reads its data through its checked routes. A client that takes
   * it says so in its socket URL, and only then does the room send one.
   */
  signal?(kind: Signal): void;
  emit(state: DocumentState<Replica, Selection, Code>): void;
}>;

export class DocumentClient<
  Replica extends DocumentReplica<Update, StateVector, Code>,
  Update,
  StateVector,
  Selection,
  Code extends string,
  Room = unknown,
  Signal extends string = never,
> {
  readonly #config: DocumentClientConfig<
    Replica,
    Update,
    StateVector,
    Selection,
    Code,
    Room,
    Signal
  >;
  readonly #presence: RoomPresence<
    Code,
    Selection,
    SyncClientMessage<Selection, StateVector, Update>
  >;
  #replica: Replica;
  #pending: Pending<StateVector> = { kind: "idle" };
  #agents: readonly CollaborationAgentActivity[] = [];
  #access: "read" | "edit" = "read";
  #generation: number | null = null;
  #revision = 0;
  #acknowledgedRevision = 0;
  #syncFailures = 0;
  readonly #beforeUnload = this.#onBeforeUnload.bind(this);

  /** Call `connect` once the page holds the client. */
  constructor(
    config: DocumentClientConfig<
      Replica,
      Update,
      StateVector,
      Selection,
      Code,
      Room,
      Signal
    >,
  ) {
    this.#config = config;
    this.#replica = config.create();
    this.#presence = new RoomPresence<
      Code,
      Selection,
      SyncClientMessage<Selection, StateVector, Update>
    >(
      { ...config, signals: config.signal !== undefined },
      config.encode,
      {
        connecting: this.emit.bind(this),
        opened: this.#requestSync.bind(this),
        received: this.#received.bind(this),
        closed: this.#closed.bind(this),
      },
      { live: this.#live.bind(this), frame: (pointer) => pointer },
    );
    window.addEventListener("beforeunload", this.#beforeUnload);
  }

  get replica(): Replica {
    return this.#replica;
  }

  /** The number of local edits so far. */
  get revision(): number {
    return this.#revision;
  }

  get access(): "read" | "edit" {
    return this.#access;
  }

  get connection(): DocumentConnection {
    return this.#presence.socket.kind;
  }

  connect(): void {
    this.#presence.socket.connect();
  }

  dispose(): void {
    this.#presence.pointer.dispose();
    this.#presence.socket.close();
    window.removeEventListener("beforeunload", this.#beforeUnload);
    this.#replica.destroy();
  }

  hasUnsyncedEdits(): boolean {
    return (
      this.#revision > this.#acknowledgedRevision ||
      this.#config.unsavedInput?.() === true
    );
  }

  isSynced(): boolean {
    return (
      this.#presence.socket.kind === "connected" &&
      this.#presence.socket.isOpen() &&
      this.#settled()
    );
  }

  /** Connects again after a failure that `retry.recovery` allows. */
  retry(): void {
    const code = this.#presence.socket.failure;
    if (code === null || this.#config.retry?.recovery(code) !== "retry") {
      return;
    }
    this.#syncFailures = 0;
    this.#presence.socket.connect();
  }

  /**
   * Asks the room for the document again on the open socket. False when an
   * edit waits for the room or the socket is not connected.
   */
  resync(): boolean {
    if (this.#presence.socket.kind !== "connected" || !this.#settled()) {
      return false;
    }
    const vector = this.#replica.stateVector();
    if (!vector.ok) {
      return false;
    }
    this.#presence.socket.mark("awaiting_sync");
    this.#send({ kind: "sync_request", stateVector: vector.value });
    return true;
  }

  /** Sends a local edit to the room. False when it changed nothing. */
  edit(result: Result<Update | null, Code>): boolean {
    if (!result.ok) {
      if (
        this.#config.ignoredEditFailures?.includes(result.error.code) === true
      ) {
        this.emit();
      } else {
        this.fail(result.error.code);
      }
      return false;
    }
    if (result.value === null) {
      return false;
    }
    this.#revision++;
    if (this.#live() && this.#pending.kind === "idle") {
      this.#submit(result.value, "edit");
    }
    this.emit();
    return true;
  }

  sendPresence(selection: Selection | null): void {
    if (!this.#live()) {
      return;
    }
    this.#send({
      kind: "presence_update",
      state: selection === null ? "viewing" : "editing",
      selection,
    });
  }

  /** Pointer positions go as fractions of `element`, or of the surface. */
  setPointerSurface(element: HTMLElement | null): void {
    this.#presence.pointer.setSurface(element);
  }

  hidePointer(): void {
    this.#presence.pointer.hide();
  }

  fail(code: Code): void {
    if (this.#retries(code)) {
      this.#syncFailures++;
      this.#presence.socket.reconnect();
      return;
    }
    this.#presence.socket.fail(code);
    this.#presence.pointer.lost();
    this.#config.lost?.();
    this.emit();
  }

  /** Shows the view again. */
  emit(): void {
    const connection = this.#presence.socket.kind;
    if (connection === "closed") {
      return;
    }
    const settled = this.#settled();
    const base = {
      replica: this.#replica,
      connection,
      access: this.#access,
      participants: this.#presence.view(),
      agents: this.#agents,
      settled,
    };
    const code = this.#presence.socket.failure;
    this.#config.emit(
      code === null
        ? { ...base, status: statusOf(connection, settled) }
        : { ...base, status: "failed", code },
    );
  }

  #requestSync(): void {
    const vector = this.#replica.stateVector();
    if (!vector.ok) {
      return this.fail(vector.error.code);
    }
    this.#send({ kind: "sync_request", stateVector: vector.value });
  }

  #received(frame: unknown): void {
    const parsed = this.#config.parse(frame);
    if (!parsed.ok) {
      return this.fail(parsed.error.code);
    }
    const message = parsed.value;
    if (isSignal<Signal>(message)) {
      this.#config.signal?.(message.kind);
      return;
    }
    this.#handle(message);
  }

  #handle(
    message: ServerMessage<Selection, StateVector, Update, Code, Room>,
  ): void {
    switch (message.kind) {
      case "sync_response": {
        if (this.#presence.socket.kind !== "awaiting_sync") {
          return this.fail(this.#config.invalidMessage);
        }
        const generation = this.#config.generation?.(message) ?? null;
        if (generation !== null) {
          if (this.#generation !== null && this.#generation !== generation) {
            return this.#replace();
          }
          this.#generation = generation;
        }
        if (this.#config.syncResponse?.(message) === false) {
          return;
        }
        this.#access = message.access;
        this.#presence.sessionId = message.sessionId;
        const applied = this.#replica.apply(message.missingUpdate);
        if (!applied.ok) {
          return this.fail(applied.error.code);
        }
        this.#config.synced?.(message);
        if (this.#config.retry === undefined) {
          this.#presence.socket.resetBackoff();
        }
        this.#pending = { kind: "idle" };
        if (message.access === "edit") {
          const update = this.#replica.syncUpdate(message.serverStateVector);
          if (!update.ok) {
            return this.fail(update.error.code);
          }
          this.#presence.socket.mark("syncing");
          this.#submit(update.value, "sync");
        } else {
          this.#connected();
        }
        this.sendPresence(this.#config.presence());
        break;
      }
      case "update_broadcast": {
        const applied = this.#replica.apply(message.update);
        if (!applied.ok) {
          return this.fail(applied.error.code);
        }
        this.#config.updated?.();
        break;
      }
      case "update_accepted": {
        const pending = this.#pending;
        if (pending.kind === "idle" || pending.updateId !== message.updateId) {
          return this.fail(this.#config.invalidMessage);
        }
        this.#acknowledgedRevision = Math.max(
          this.#acknowledgedRevision,
          pending.revision,
        );
        this.#pending = { kind: "idle" };
        if (pending.kind === "sync") {
          this.#connected();
        }
        if (this.#revision > this.#acknowledgedRevision) {
          const update = this.#replica.syncUpdate(pending.stateVector);
          if (!update.ok) {
            return this.fail(update.error.code);
          }
          this.#submit(update.value, "edit");
        }
        break;
      }
      case "presence_changed":
        this.#presence.participants = message.participants;
        this.#agents = message.agents;
        break;
      case "failure":
        return this.fail(message.code);
      default:
        return assertNever(message, "Unexpected document client message");
    }
    this.emit();
  }

  /** Starts again from an empty replica on the open socket. */
  #replace(): void {
    this.#generation = null;
    this.#replica.destroy();
    this.#replica = this.#config.create();
    this.#revision = 0;
    this.#acknowledgedRevision = 0;
    this.#pending = { kind: "idle" };
    this.#presence.socket.reopen();
  }

  #connected(): void {
    this.#presence.socket.mark("connected");
    if (this.#config.retry !== undefined) {
      this.#presence.socket.resetBackoff();
      this.#syncFailures = 0;
    }
  }

  #submit(update: Update, kind: "sync" | "edit"): void {
    const stateVector = this.#replica.stateVector();
    if (!stateVector.ok) {
      return this.fail(stateVector.error.code);
    }
    const updateId = crypto.randomUUID();
    this.#pending = {
      kind,
      updateId,
      revision: this.#revision,
      stateVector: stateVector.value,
    };
    this.#send({ kind: "submit_update", updateId, update });
  }

  #send(message: SyncClientMessage<Selection, StateVector, Update>): void {
    this.#presence.socket.send(message);
  }

  #closed(): void {
    this.#presence.lost();
    if (this.#config.keepAgents !== true) {
      this.#agents = [];
    }
    this.#config.lost?.();
    this.emit();
  }

  #retries(code: Code): boolean {
    const retry = this.#config.retry;
    return (
      retry !== undefined &&
      this.#presence.socket.hasSocket() &&
      retry.recovery(code) === "retry" &&
      this.#syncFailures < retry.limit
    );
  }

  #live(): boolean {
    return (
      this.#presence.socket.kind === "connected" ||
      this.#presence.socket.kind === "syncing"
    );
  }

  #settled(): boolean {
    return (
      this.#pending.kind === "idle" &&
      this.#revision <= this.#acknowledgedRevision
    );
  }

  /** A participant other than this page's own session is in the room. */
  #onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.hasUnsyncedEdits()) {
      return;
    }
    event.preventDefault();
    event.returnValue = "";
  }
}

/** The WebSocket URL of a path on this origin. */
export function webSocketUrl(path: string): string {
  const url = new URL(path, window.location.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

function statusOf(
  connection: DocumentConnection,
  settled: boolean,
): "connecting" | "syncing" | "synced" | "reconnecting" {
  if (connection === "reconnecting") {
    return "reconnecting";
  }
  if (connection === "connecting" || connection === "awaiting_sync") {
    return "connecting";
  }
  return connection === "syncing" || !settled ? "syncing" : "synced";
}

function socketOf<Failure>(connection: Connection<Failure>): WebSocket | null {
  switch (connection.kind) {
    case "connecting":
    case "awaiting_sync":
    case "syncing":
    case "connected":
      return connection.socket;
    case "reconnecting":
    case "failed":
    case "closed":
      return null;
    default:
      return assertNever(connection, "Unexpected document connection");
  }
}
