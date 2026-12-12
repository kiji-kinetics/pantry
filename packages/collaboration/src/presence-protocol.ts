import {
  encodeProtocolFrame,
  hasExactMessageFields,
  isShortProtocolText,
  parseProtocolFrame,
  type CollaborationParticipant,
} from "./wire.ts";
import {
  parseParticipants,
  parsePresenceClientMessage,
  type PresenceClientMessage,
} from "./presence-frames.ts";
import type { SyncMessageFields, SyncParsed } from "./sync-protocol.ts";

/**
 * The protocol of a room of presence only (FND-10, Plan 111): a page with no
 * shared document, such as the Books, whose people see each other and hear
 * that the data changed. A client joins, then sends its pointer and its
 * selection. The room answers the join, sends the participants, and sends
 * the events of the page, such as `changed`. An event carries no content: a
 * page reads the content through its checked routes.
 */

/** The failures of a presence room. */
export type PresenceFailureCode =
  "invalid_message" | "access_revoked" | "storage_unavailable" | "room_full";

const PRESENCE_FAILURE_CODES: ReadonlySet<unknown> =
  new Set<PresenceFailureCode>([
    "invalid_message",
    "access_revoked",
    "storage_unavailable",
    "room_full",
  ]);

export type PresenceRoomClientMessage<Selection> =
  PresenceClientMessage<Selection> | Readonly<{ kind: "join" }>;

type PresenceRoomServerMessage<Selection, Event> =
  | Readonly<{ kind: "joined"; sessionId: string; access: "read" | "edit" }>
  | Readonly<{
      kind: "presence_changed";
      participants: readonly CollaborationParticipant<Selection>[];
    }>
  | Readonly<{ kind: "failure"; code: PresenceFailureCode }>
  | Event;

/** The fields of each event, in this order on the wire, and their check. */
type PresenceEvents<Event extends Readonly<{ kind: string }>> = Readonly<
  Record<Event["kind"], SyncMessageFields>
>;

export type PresenceProtocol<Selection, Event> = Readonly<{
  parseClientMessage(
    frame: unknown,
  ): SyncParsed<PresenceRoomClientMessage<Selection>, PresenceFailureCode>;
  parseServerMessage(
    frame: unknown,
  ): SyncParsed<
    PresenceRoomServerMessage<Selection, Event>,
    PresenceFailureCode
  >;
  encodeClientMessage(message: PresenceRoomClientMessage<Selection>): string;
  encodeServerMessage(
    message: PresenceRoomServerMessage<Selection, Event>,
  ): string;
}>;

export function createPresenceProtocol<
  Selection,
  Event extends Readonly<{ kind: string }>,
>(
  spec: Readonly<{
    protocol: string;
    frameLimit: number;
    isSelection: (value: unknown) => value is Selection | null;
    events: PresenceEvents<Event>;
  }>,
): PresenceProtocol<Selection, Event> {
  type Server = PresenceRoomServerMessage<Selection, Event>;
  const events: Readonly<Record<string, SyncMessageFields>> = spec.events;

  function invalid(): SyncParsed<never, PresenceFailureCode> {
    return { ok: false, error: { code: "invalid_message" } };
  }

  function eventOf(kind: unknown): SyncMessageFields | null {
    return typeof kind === "string" && Object.hasOwn(events, kind)
      ? (events[kind] ?? null)
      : null;
  }

  function envelope(value: Readonly<Record<string, unknown>>): string {
    return encodeProtocolFrame(spec.protocol, value);
  }

  function parseClientMessage(
    frame: unknown,
  ): SyncParsed<PresenceRoomClientMessage<Selection>, PresenceFailureCode> {
    const raw = parseProtocolFrame(frame, spec.protocol, spec.frameLimit);
    if (raw === null) return invalid();
    if (raw.kind === "join")
      return hasExactMessageFields(raw)
        ? { ok: true, value: { kind: "join" } }
        : invalid();
    const presence = parsePresenceClientMessage(raw, spec.isSelection);
    return presence === null ? invalid() : { ok: true, value: presence };
  }

  function parseServerMessage(
    frame: unknown,
  ): SyncParsed<Server, PresenceFailureCode> {
    const raw = parseProtocolFrame(frame, spec.protocol, spec.frameLimit);
    if (raw === null) return invalid();
    switch (raw.kind) {
      case "joined":
        return hasExactMessageFields(raw, "sessionId", "access") &&
          isShortProtocolText(raw.sessionId) &&
          (raw.access === "read" || raw.access === "edit")
          ? {
              ok: true,
              value: {
                kind: "joined",
                sessionId: raw.sessionId,
                access: raw.access,
              },
            }
          : invalid();
      case "presence_changed": {
        if (!hasExactMessageFields(raw, "participants")) return invalid();
        const participants = parseParticipants(
          raw.participants,
          spec.isSelection,
        );
        return participants === null
          ? invalid()
          : { ok: true, value: { kind: "presence_changed", participants } };
      }
      case "failure":
        return hasExactMessageFields(raw, "code") &&
          PRESENCE_FAILURE_CODES.has(raw.code)
          ? {
              ok: true,
              value: { kind: "failure", code: raw.code as PresenceFailureCode },
            }
          : invalid();
      default: {
        const event = eventOf(raw.kind);
        if (
          event === null ||
          !hasExactMessageFields(raw, ...event.fields) ||
          !event.isValid(raw)
        )
          return invalid();
        return {
          ok: true,
          value: Object.fromEntries([
            ["kind", raw.kind],
            ...event.fields.map((field) => [field, raw[field]]),
          ]) as Event,
        };
      }
    }
  }

  function encodeClientMessage(
    message: PresenceRoomClientMessage<Selection>,
  ): string {
    return envelope(message);
  }

  function encodeServerMessage(message: Server): string {
    const fields: Readonly<Record<string, unknown>> = message;
    const event = eventOf(fields.kind);
    if (event === null) return envelope(fields);
    return envelope(
      Object.fromEntries([
        ["kind", fields.kind],
        ...event.fields.map((field) => [field, fields[field]]),
      ]),
    );
  }

  return {
    parseClientMessage,
    parseServerMessage,
    encodeClientMessage,
    encodeServerMessage,
  };
}
