// The pages of a room of presence only (Plan 111), such as the Books and the
// recipe sheets, as a journey sees them: the frames of each page, its people
// and the events of the room.
import { exports } from "cloudflare:workers";
import type {
  CollaborationParticipant,
  PresenceProtocol,
} from "@kiji-kinetics/collaboration";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";
import type { OrganisationDO } from "../../src/actors/organisation";
import {
  controlReadHeaders,
  PUBLIC_ORIGIN,
} from "./hibernatable-socket-support";

/** One open page of a presence room: its frames, its people and its events. */
export class PresencePage<Selection, Event extends Readonly<{ kind: string }>> {
  readonly frames: string[] = [];
  readonly events: Event[] = [];
  readonly failures: string[] = [];
  participants: readonly CollaborationParticipant<Selection>[] = [];
  sessionId: string | null = null;
  access: "read" | "edit" | null = null;

  constructor(
    readonly socket: WebSocket,
    private readonly protocol: PresenceProtocol<Selection, Event>,
  ) {
    socket.addEventListener("message", (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      this.frames.push(event.data);
      const parsed = protocol.parseServerMessage(event.data);
      if (!parsed.ok) return;
      const message = parsed.value as Readonly<Record<string, unknown>>;
      switch (message.kind) {
        case "joined":
          this.sessionId = message.sessionId as string;
          this.access = message.access as "read" | "edit";
          return;
        case "presence_changed":
          this.participants =
            message.participants as readonly CollaborationParticipant<Selection>[];
          return;
        case "failure":
          this.failures.push(message.code as string);
          return;
        default:
          this.events.push(parsed.value as Event);
      }
    });
  }

  join(): void {
    this.socket.send(this.protocol.encodeClientMessage({ kind: "join" }));
  }

  select(selection: Selection | null): void {
    this.socket.send(
      this.protocol.encodeClientMessage({
        kind: "presence_update",
        state: selection === null ? "viewing" : "editing",
        selection,
      }),
    );
  }

  point(x: number, y: number, anchor: string): void {
    this.socket.send(
      this.protocol.encodeClientMessage({
        kind: "pointer_update",
        position: { x, y },
        anchor,
      }),
    );
  }

  other(
    sessionId: string | null,
  ): CollaborationParticipant<Selection> | undefined {
    return this.participants.find((each) => each.sessionId === sessionId);
  }
}

/** The status of a socket request that the route may refuse. */
export async function socketStatus(
  url: string,
  session: IssuedControlSession,
): Promise<number> {
  const response = await exports.default.fetch(url, {
    headers: {
      ...controlReadHeaders(session),
      Upgrade: "websocket",
      Origin: PUBLIC_ORIGIN,
    },
  });
  response.webSocket?.accept();
  response.webSocket?.close(1000, "refused");
  return response.status;
}

/** The rows that each object changed, without the lines of zero. */
export function changedRows(
  counts: Readonly<Record<string, number>>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(counts).filter(
      ([line, amount]) => amount !== 0 && line.startsWith("rows "),
    ),
  );
}

/** The time of the Actor's next socket sweep, or null with none. */
export function readSocketSweep(
  _instance: OrganisationDO,
  state: DurableObjectState,
): number | null {
  const row = state.storage.sql
    .exec<{ due_at: number }>(
      "SELECT due_at FROM hibernatable_socket_sweep WHERE singleton = 1",
    )
    .toArray()[0];
  return row?.due_at ?? null;
}
