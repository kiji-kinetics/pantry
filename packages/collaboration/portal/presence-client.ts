import type {
  PresenceFailureCode,
  PresenceProtocol,
  PresenceRoomClientMessage,
} from "@kiji-kinetics/collaboration";
import type { CollaborationParticipant } from "@kiji-kinetics/collaboration";
import { RoomPresence, type DocumentParticipant } from "./document-client";
import type { PointerAnchorFinder } from "./pointer-tracker";

/**
 * The Portal's side of a room of presence only (FND-10, Plan 111): a page
 * with no shared document, such as the Books. The client joins the room on
 * each open of its socket, sends the person's pointer and selection, and
 * hands each event of the room, such as `changed`, to the page. The page
 * reads its data through its checked routes; the room sends no content.
 */

export type PresenceState<Selection> = Readonly<{
  status: "connecting" | "connected" | "reconnecting" | "failed";
  /** Why the room ended the socket, for a failed connection. */
  code: PresenceFailureCode | null;
  access: "read" | "edit";
  participants: readonly DocumentParticipant<Selection>[];
}>;

type PresenceClientConfig<Selection, Event> = Readonly<{
  url: string;
  protocol: PresenceProtocol<Selection, Event>;
  /** Pointer positions go to the room as shares of this element. */
  surface: HTMLElement;
  /** Finds the named element under the pointer, such as a sheet cell. */
  pointerAnchor?: PointerAnchorFinder;
  emit(state: PresenceState<Selection>): void;
  /** The socket joined the room: the page reads its data again. */
  joined(count: number): void;
  /** An event of the room, such as a change of the data. */
  event(event: Event): void;
}>;

export class PresenceClient<Selection, Event> {
  readonly #config: PresenceClientConfig<Selection, Event>;
  readonly #presence: RoomPresence<
    PresenceFailureCode,
    Selection,
    PresenceRoomClientMessage<Selection>
  >;
  #access: "read" | "edit" = "read";
  #joined = false;
  #joins = 0;
  #selection: Selection | null = null;

  /** Call `connect` once the page holds the client. */
  constructor(config: PresenceClientConfig<Selection, Event>) {
    this.#config = config;
    const protocol = config.protocol;
    this.#presence = new RoomPresence<
      PresenceFailureCode,
      Selection,
      PresenceRoomClientMessage<Selection>
    >(
      config,
      (message: PresenceRoomClientMessage<Selection>) =>
        protocol.encodeClientMessage(message),
      {
        connecting: this.#emit.bind(this),
        opened: this.#opened.bind(this),
        received: this.#received.bind(this),
        closed: this.#closed.bind(this),
      },
      { live: () => this.#joined, frame: (pointer) => pointer },
    );
  }

  connect(): void {
    this.#presence.socket.connect();
  }

  dispose(): void {
    this.#presence.pointer.dispose();
    this.#presence.socket.close();
  }

  /** Connects again after a failure that a retry can repair. */
  retry(): void {
    if (this.#presence.socket.failure === "storage_unavailable")
      this.#presence.socket.connect();
  }

  /** The person's selection; null is no selection. */
  select(selection: Selection | null): void {
    if (JSON.stringify(selection) === JSON.stringify(this.#selection)) return;
    this.#selection = selection;
    this.#sendSelection();
  }

  #sendSelection(): void {
    if (!this.#joined) return;
    const selection = this.#access === "edit" ? this.#selection : null;
    this.#presence.socket.send({
      kind: "presence_update",
      state: selection === null ? "viewing" : "editing",
      selection,
    });
  }

  #opened(): void {
    this.#joined = false;
    this.#presence.socket.send({ kind: "join" });
  }

  #received(frame: unknown): void {
    const parsed = this.#config.protocol.parseServerMessage(frame);
    if (!parsed.ok) {
      this.#fail(parsed.error.code);
      return;
    }
    const message = parsed.value as Readonly<{ kind: string }>;
    switch (message.kind) {
      case "joined": {
        const joined = parsed.value as Readonly<{
          sessionId: string;
          access: "read" | "edit";
        }>;
        this.#presence.sessionId = joined.sessionId;
        this.#access = joined.access;
        this.#joined = true;
        this.#joins += 1;
        this.#presence.socket.mark("connected");
        this.#presence.socket.resetBackoff();
        this.#sendSelection();
        this.#config.joined(this.#joins);
        break;
      }
      case "presence_changed":
        this.#presence.participants = (
          parsed.value as Readonly<{
            participants: readonly CollaborationParticipant<Selection>[];
          }>
        ).participants;
        break;
      case "failure":
        this.#fail(
          (parsed.value as Readonly<{ code: PresenceFailureCode }>).code,
        );
        return;
      default:
        this.#config.event(parsed.value as Event);
        return;
    }
    this.#emit();
  }

  #fail(code: PresenceFailureCode): void {
    this.#presence.lost();
    this.#joined = false;
    this.#presence.socket.fail(code);
    this.#emit();
  }

  #closed(): void {
    this.#presence.lost();
    this.#joined = false;
    this.#emit();
  }

  #emit(): void {
    const connection = this.#presence.socket.kind;
    if (connection === "closed") return;
    this.#config.emit({
      status:
        connection === "failed"
          ? "failed"
          : connection === "reconnecting"
            ? "reconnecting"
            : this.#joined
              ? "connected"
              : "connecting",
      code: this.#presence.socket.failure,
      access: this.#access,
      participants: this.#presence.view(),
    });
  }
}
