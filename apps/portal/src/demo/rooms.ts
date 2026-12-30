import {
  COLLABORATION_PING,
  COLLABORATION_PONG,
  type CollaborationParticipant,
  type PresenceProtocol,
  type SyncClientMessage,
} from "@kiji-kinetics/collaboration";

type Failed = Readonly<{ ok: false }>;
type Result<T> = Readonly<{ ok: true; value: T }> | Failed;

type RoomDocument<Update, Vector> = Readonly<{
  stateVector: () => Result<Vector>;
  syncUpdate: (vector: Vector) => Result<Update>;
  apply: (update: Update) => Readonly<{ ok: boolean }>;
}>;

type RoomMessage<Update, Vector> =
  | Readonly<{
      kind: "sync_response";
      serverStateVector: Vector;
      missingUpdate: Update;
      documentRevision: number;
      access: "edit";
      sessionId: string;
    }>
  | Readonly<{ kind: "update_accepted"; updateId: string }>;

export type Room = Readonly<{
  receive: (socket: RoomSocket, frame: string) => void;
}>;

export const ROOM_SESSION = "session_room_owner";

export function documentRoom<Update, Vector>(
  room: Readonly<{
    document: RoomDocument<Update, Vector>;
    revision: number;
    parse: (
      frame: string,
    ) => Result<SyncClientMessage<unknown, Vector, Update>>;
    encode: (message: RoomMessage<Update, Vector>) => string;
    presence: () => string;
    presenceEveryMs?: number;
  }>,
): Room {
  let { revision } = room;
  const listening = new Set<RoomSocket>();
  let timer: ReturnType<typeof setInterval> | null = null;
  const tick = (): void => {
    for (const socket of listening)
      if (socket.readyState === RoomSocket.CLOSED) listening.delete(socket);
      else socket.deliver(room.presence());
    if (listening.size === 0 && timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
  return {
    receive(socket, frame) {
      if (frame === COLLABORATION_PING)
        return socket.deliver(COLLABORATION_PONG);
      const parsed = room.parse(frame);
      if (!parsed.ok) return;
      const message = parsed.value;
      if (message.kind === "sync_request") {
        const vector = room.document.stateVector();
        const update = room.document.syncUpdate(message.stateVector);
        if (!vector.ok || !update.ok) return;
        socket.deliver(
          room.encode({
            kind: "sync_response",
            serverStateVector: vector.value,
            missingUpdate: update.value,
            documentRevision: revision,
            access: "edit",
            sessionId: ROOM_SESSION,
          }),
        );
        socket.deliver(room.presence());
        if (room.presenceEveryMs !== undefined) {
          listening.add(socket);
          timer ??= setInterval(tick, room.presenceEveryMs);
        }
      } else if (
        message.kind === "submit_update" &&
        room.document.apply(message.update).ok
      ) {
        revision += 1;
        socket.deliver(
          room.encode({ kind: "update_accepted", updateId: message.updateId }),
        );
      }
    },
  };
}

export function presenceRoom<Selection, Event>(
  room: Readonly<{
    protocol: PresenceProtocol<Selection, Event>;
    participants: () => readonly CollaborationParticipant<Selection>[];
  }>,
): Room {
  const { protocol } = room;
  return {
    receive(socket, frame) {
      if (frame === COLLABORATION_PING)
        return socket.deliver(COLLABORATION_PONG);
      const parsed = protocol.parseClientMessage(frame);
      if (!parsed.ok || parsed.value.kind !== "join") return;
      socket.deliver(
        protocol.encodeServerMessage({
          kind: "joined",
          sessionId: ROOM_SESSION,
          access: "edit",
        }),
      );
      socket.deliver(
        protocol.encodeServerMessage({
          kind: "presence_changed",
          participants: room.participants(),
        }),
      );
    },
  };
}

type SocketHandler = ((event: Event) => void) | null;

class RoomSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readonly bufferedAmount = 0;
  readonly extensions = "";
  readonly protocol = "";
  binaryType: BinaryType = "blob";
  onopen: SocketHandler = null;
  onclose: SocketHandler = null;
  onerror: SocketHandler = null;
  onmessage: SocketHandler = null;
  readyState: number = RoomSocket.CONNECTING;
  readonly url: string;
  readonly #room: Room | null;

  constructor(url: string, room: Room | null) {
    super();
    this.url = url;
    this.#room = room;
    if (room !== null) setTimeout(() => this.#open(), 40);
  }

  send(data: string): void {
    setTimeout(() => this.#room?.receive(this, data), 20);
  }

  close(): void {
    if (this.readyState === RoomSocket.CLOSED) return;
    this.readyState = RoomSocket.CLOSED;
    const event = new CloseEvent("close");
    this.dispatchEvent(event);
    this.onclose?.(event);
  }

  deliver(data: string): void {
    if (this.readyState !== RoomSocket.OPEN) return;
    setTimeout(() => {
      const event = new MessageEvent("message", { data });
      this.dispatchEvent(event);
      this.onmessage?.(event);
    }, 20);
  }

  #open(): void {
    this.readyState = RoomSocket.OPEN;
    const event = new Event("open");
    this.dispatchEvent(event);
    this.onopen?.(event);
  }
}

export function installRooms(roomOf: (path: string) => Room | null): void {
  class PageSocket extends RoomSocket {
    constructor(url: string | URL) {
      const address = String(url);
      super(address, roomOf(new URL(address, window.location.href).pathname));
    }
  }
  Object.defineProperty(window, "WebSocket", { value: PageSocket });
}
