import { assertNever, isPositiveInteger } from "@kiji-kinetics/std";
import {
  isCollaborationAgentActivities,
  type CollaborationAgentActivity,
} from "./agent-presence.ts";
import {
  decodeProtocolBytes,
  encodeProtocolBytes,
  encodeProtocolFrame,
  hasExactMessageFields,
  isCollaborationOperationId,
  isShortProtocolText,
  parseProtocolFrame,
  type CollaborationParticipant,
} from "./wire.ts";
import {
  parseParticipants,
  parsePresenceClientMessage,
  type PresenceClientMessage,
} from "./presence-frames.ts";

export type SyncDocumentRevision = Readonly<{ documentRevision: number }>;

export type SyncMessageFields = Readonly<{
  fields: readonly string[];
  isValid: (raw: Readonly<Record<string, unknown>>) => boolean;
}>;

type SyncRoomMetadata = SyncMessageFields;

const DOCUMENT_REVISION: SyncRoomMetadata = {
  fields: ["documentRevision"],
  isValid: (raw) => isPositiveInteger(raw.documentRevision),
};

const NO_FIELDS: SyncMessageFields = { fields: [], isValid: () => true };

const AGENTS: SyncMessageFields = {
  fields: ["agents"],
  isValid: (raw) => isCollaborationAgentActivities(raw.agents),
};

export type SyncServerExtension = Readonly<{
  syncResponse: unknown;
  updateAccepted: unknown;
  updateBroadcast: unknown;
  presence: unknown;
  signal: string;
}>;

export type SyncBaseExtension = Readonly<{
  syncResponse: unknown;
  updateAccepted: unknown;
  updateBroadcast: unknown;
  presence: Readonly<{ agents: readonly CollaborationAgentActivity[] }>;
  signal: never;
}>;

type SyncSignal<Kind extends string> = Kind extends string
  ? Readonly<{ kind: Kind }>
  : never;

type SyncRoomFailureCode =
  "invalid_message" | "access_revoked" | "storage_unavailable" | "room_full";

export type SyncFailureCode<DocumentCode extends string> =
  DocumentCode | SyncRoomFailureCode;

export type SyncParsed<T, Code extends string> =
  | Readonly<{ ok: true; value: T; error?: never }>
  | Readonly<{ ok: false; error: Readonly<{ code: Code }>; value?: never }>;

type Encoded = { encode(): Uint8Array };

export type SyncClientMessage<Selection, StateVector, Update> =
  | PresenceClientMessage<Selection>
  | Readonly<{ kind: "sync_request"; stateVector: StateVector }>
  | Readonly<{ kind: "submit_update"; updateId: string; update: Update }>;

export type SyncServerMessage<
  Selection,
  StateVector,
  Update,
  DocumentCode extends string,
  Metadata extends Readonly<Record<string, unknown>> = SyncDocumentRevision,
  Extension extends SyncServerExtension = SyncBaseExtension,
> =
  | (Readonly<{
      kind: "sync_response";
      serverStateVector: StateVector;
      missingUpdate: Update;
      access: "read" | "edit";
      sessionId: string;
    }> &
      Metadata &
      Extension["syncResponse"])
  | (Readonly<{ kind: "update_accepted"; updateId: string }> &
      Extension["updateAccepted"])
  | (Readonly<{ kind: "update_broadcast"; update: Update }> &
      Extension["updateBroadcast"])
  | (Readonly<{
      kind: "presence_changed";
      participants: readonly CollaborationParticipant<Selection>[];
    }> &
      Extension["presence"])
  | SyncSignal<Extension["signal"]>
  | Readonly<{ kind: "failure"; code: SyncFailureCode<DocumentCode> }>;

export type SyncProtocolSpec<
  Selection,
  StateVector extends Encoded,
  Update extends Encoded,
  DocumentCode extends string,
  Extension extends SyncServerExtension = SyncBaseExtension,
> = Readonly<{
  protocol: string;
  frameLimit: number;
  label: string;
  isSelection: (value: unknown) => value is Selection | null;
  parseStateVector: (
    bytes: Uint8Array,
  ) => SyncParsed<StateVector, DocumentCode>;
  parseUpdate: (bytes: Uint8Array) => SyncParsed<Update, DocumentCode>;
  documentFailureCodes: readonly DocumentCode[];
  roomMetadata?: SyncRoomMetadata;
  syncResponseFields?: SyncMessageFields;
  updateAcceptedFields?: SyncMessageFields;
  updateBroadcastFields?: SyncMessageFields;
  presenceFields?: SyncMessageFields;
  signals?: readonly Extension["signal"][];
}>;

const ROOM_FAILURE_CODES: readonly SyncRoomFailureCode[] = [
  "invalid_message",
  "access_revoked",
  "storage_unavailable",
  "room_full",
];

export function createSyncProtocol<
  Selection,
  StateVector extends Encoded,
  Update extends Encoded,
  DocumentCode extends string,
  Metadata extends Readonly<Record<string, unknown>> = SyncDocumentRevision,
  Extension extends SyncServerExtension = SyncBaseExtension,
>(
  spec: SyncProtocolSpec<
    Selection,
    StateVector,
    Update,
    DocumentCode,
    Extension
  >,
) {
  type Code = SyncFailureCode<DocumentCode>;
  type Client = SyncClientMessage<Selection, StateVector, Update>;
  type Server = SyncServerMessage<
    Selection,
    StateVector,
    Update,
    DocumentCode,
    Metadata,
    Extension
  >;
  type Message<Kind> = Extract<Server, { kind: Kind }>;
  type Signal = SyncSignal<Extension["signal"]>;
  const metadata = spec.roomMetadata ?? DOCUMENT_REVISION;
  const syncTail = spec.syncResponseFields ?? NO_FIELDS;
  const accepted = spec.updateAcceptedFields ?? NO_FIELDS;
  const broadcast = spec.updateBroadcastFields ?? NO_FIELDS;
  const presence = spec.presenceFields ?? AGENTS;
  const signals: ReadonlySet<unknown> = new Set(spec.signals);

  function pick(
    part: SyncMessageFields,
    source: Readonly<Record<string, unknown>>,
  ): Record<string, unknown> {
    return Object.fromEntries(
      part.fields.map((field) => [field, source[field]]),
    );
  }

  function isSignalKind(kind: unknown): kind is Extension["signal"] {
    return signals.has(kind);
  }

  function isSignal(message: Server): message is Signal {
    return signals.has(message.kind);
  }

  const failureCodes: ReadonlySet<string> = new Set<string>([
    ...spec.documentFailureCodes,
    ...ROOM_FAILURE_CODES,
  ]);

  function invalid(): SyncParsed<never, Code> {
    return { ok: false, error: { code: "invalid_message" } };
  }

  function envelope(value: Readonly<Record<string, unknown>>): string {
    return encodeProtocolFrame(spec.protocol, value);
  }

  function isFailureCode(value: unknown): value is Code {
    return typeof value === "string" && failureCodes.has(value);
  }

  function parseClientMessage(frame: unknown): SyncParsed<Client, Code> {
    const raw = parseProtocolFrame(frame, spec.protocol, spec.frameLimit);
    if (raw === null) return invalid();
    switch (raw.kind) {
      case "pointer_update":
      case "presence_update": {
        const presence = parsePresenceClientMessage(raw, spec.isSelection);
        return presence === null ? invalid() : { ok: true, value: presence };
      }
      case "sync_request": {
        if (!hasExactMessageFields(raw, "stateVector")) return invalid();
        const bytes = decodeProtocolBytes(raw.stateVector);
        if (bytes === null) return invalid();
        const stateVector = spec.parseStateVector(bytes);
        return stateVector.ok
          ? {
              ok: true,
              value: { kind: "sync_request", stateVector: stateVector.value },
            }
          : stateVector;
      }
      case "submit_update": {
        if (
          !hasExactMessageFields(raw, "updateId", "update") ||
          !isCollaborationOperationId(raw.updateId)
        )
          return invalid();
        const bytes = decodeProtocolBytes(raw.update);
        if (bytes === null) return invalid();
        const update = spec.parseUpdate(bytes);
        return update.ok
          ? {
              ok: true,
              value: {
                kind: "submit_update",
                updateId: raw.updateId,
                update: update.value,
              },
            }
          : update;
      }
      default:
        return invalid();
    }
  }

  function parseServerMessage(frame: unknown): SyncParsed<Server, Code> {
    const raw = parseProtocolFrame(frame, spec.protocol, spec.frameLimit);
    if (raw === null) return invalid();
    switch (raw.kind) {
      case "sync_response": {
        if (
          !hasExactMessageFields(
            raw,
            "serverStateVector",
            "missingUpdate",
            ...metadata.fields,
            "access",
            "sessionId",
            ...syncTail.fields,
          ) ||
          !metadata.isValid(raw) ||
          !syncTail.isValid(raw) ||
          !isShortProtocolText(raw.sessionId) ||
          (raw.access !== "read" && raw.access !== "edit")
        )
          return invalid();
        const vectorBytes = decodeProtocolBytes(raw.serverStateVector);
        const updateBytes = decodeProtocolBytes(raw.missingUpdate);
        if (vectorBytes === null || updateBytes === null) return invalid();
        const vector = spec.parseStateVector(vectorBytes);
        const update = spec.parseUpdate(updateBytes);
        if (!vector.ok) return vector;
        if (!update.ok) return update;
        return {
          ok: true,
          value: {
            kind: "sync_response",
            serverStateVector: vector.value,
            missingUpdate: update.value,
            ...pick(metadata, raw),
            access: raw.access,
            sessionId: raw.sessionId,
            ...pick(syncTail, raw),
          } as Message<"sync_response">,
        };
      }
      case "update_accepted":
        return hasExactMessageFields(raw, "updateId", ...accepted.fields) &&
          accepted.isValid(raw) &&
          isCollaborationOperationId(raw.updateId)
          ? {
              ok: true,
              value: {
                kind: "update_accepted",
                updateId: raw.updateId,
                ...pick(accepted, raw),
              } as Message<"update_accepted">,
            }
          : invalid();
      case "update_broadcast": {
        if (
          !hasExactMessageFields(raw, "update", ...broadcast.fields) ||
          !broadcast.isValid(raw)
        )
          return invalid();
        const bytes = decodeProtocolBytes(raw.update);
        if (bytes === null) return invalid();
        const update = spec.parseUpdate(bytes);
        return update.ok
          ? {
              ok: true,
              value: {
                kind: "update_broadcast",
                update: update.value,
                ...pick(broadcast, raw),
              } as Message<"update_broadcast">,
            }
          : update;
      }
      case "presence_changed": {
        if (
          !hasExactMessageFields(raw, "participants", ...presence.fields) ||
          !presence.isValid(raw)
        )
          return invalid();
        const participants = parseParticipants(
          raw.participants,
          spec.isSelection,
        );
        if (participants === null) return invalid();
        return {
          ok: true,
          value: {
            kind: "presence_changed",
            participants,
            ...pick(presence, raw),
          } as Message<"presence_changed">,
        };
      }
      case "failure":
        return hasExactMessageFields(raw, "code") && isFailureCode(raw.code)
          ? { ok: true, value: { kind: "failure", code: raw.code } }
          : invalid();
      default:
        return isSignalKind(raw.kind) && hasExactMessageFields(raw)
          ? { ok: true, value: { kind: raw.kind } as Signal }
          : invalid();
    }
  }

  function encodeClientMessage(message: Client): string {
    switch (message.kind) {
      case "sync_request":
        return envelope({
          kind: message.kind,
          stateVector: encodeProtocolBytes(message.stateVector.encode()),
        });
      case "submit_update":
        return envelope({
          kind: message.kind,
          updateId: message.updateId,
          update: encodeProtocolBytes(message.update.encode()),
        });
      case "presence_update":
      case "pointer_update":
        return envelope(message);
      default:
        return assertNever(message, `Unexpected ${spec.label} protocol branch`);
    }
  }

  function encodeServerMessage(message: Server): string {
    if (isSignal(message)) return envelope(message);
    switch (message.kind) {
      case "sync_response":
        return envelope({
          kind: message.kind,
          serverStateVector: encodeProtocolBytes(
            message.serverStateVector.encode(),
          ),
          missingUpdate: encodeProtocolBytes(message.missingUpdate.encode()),
          ...pick(metadata, message),
          access: message.access,
          sessionId: message.sessionId,
          ...pick(syncTail, message),
        });
      case "update_broadcast":
        return envelope({
          kind: message.kind,
          update: encodeProtocolBytes(message.update.encode()),
          ...pick(broadcast, message),
        });
      case "update_accepted":
      case "presence_changed":
      case "failure":
        return envelope(message);
      default:
        return assertNever(message, `Unexpected ${spec.label} protocol branch`);
    }
  }

  return {
    parseClientMessage,
    parseServerMessage,
    encodeClientMessage,
    encodeServerMessage,
  };
}
