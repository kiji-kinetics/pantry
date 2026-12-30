import { isRecord } from "@kiji-kinetics/std";
import {
  COLLABORATION_SOCKET_LIMIT,
  hasExactMessageFields,
  isCollaborationPointer,
  isCollaborationPointerAnchor,
  isCollaborationPointerPosition,
  isCollaborationPresenceState,
  isShortProtocolText,
  type CollaborationParticipant,
  type CollaborationPointerAnchor,
  type CollaborationPointerPosition,
  type CollaborationPresenceState,
} from "./wire.ts";

export type PresenceClientMessage<Selection> =
  | Readonly<{
      kind: "pointer_update";
      position: CollaborationPointerPosition | null;
      anchor?: CollaborationPointerAnchor;
    }>
  | Readonly<{
      kind: "presence_update";
      state: CollaborationPresenceState;
      selection: Selection | null;
    }>;

export function parsePresenceClientMessage<Selection>(
  raw: Readonly<Record<string, unknown>>,
  isSelection: (value: unknown) => value is Selection | null,
): PresenceClientMessage<Selection> | null {
  switch (raw.kind) {
    case "pointer_update":
      if (
        hasExactMessageFields({ ...raw }, "position") &&
        isCollaborationPointerPosition(raw.position)
      )
        return { kind: "pointer_update", position: raw.position };
      return hasExactMessageFields({ ...raw }, "position", "anchor") &&
        raw.position !== null &&
        isCollaborationPointerPosition(raw.position) &&
        isCollaborationPointerAnchor(raw.anchor)
        ? { kind: "pointer_update", position: raw.position, anchor: raw.anchor }
        : null;
    case "presence_update":
      return hasExactMessageFields({ ...raw }, "state", "selection") &&
        isCollaborationPresenceState(raw.state) &&
        isSelection(raw.selection)
        ? {
            kind: "presence_update",
            state: raw.state,
            selection: raw.selection,
          }
        : null;
    default:
      return null;
  }
}

export function parseParticipants<Selection>(
  value: unknown,
  isSelection: (value: unknown) => value is Selection | null,
): CollaborationParticipant<Selection>[] | null {
  if (!Array.isArray(value) || value.length > COLLABORATION_SOCKET_LIMIT)
    return null;
  const participants: CollaborationParticipant<Selection>[] = [];
  for (const item of value) {
    if (
      !isRecord(item) ||
      Object.keys(item).length !== 7 ||
      !isShortProtocolText(item.sessionId) ||
      !isShortProtocolText(item.userId) ||
      !isShortProtocolText(item.displayName) ||
      !isCollaborationPresenceState(item.state) ||
      !isSelection(item.selection) ||
      typeof item.activeAt !== "number" ||
      !Number.isSafeInteger(item.activeAt) ||
      item.activeAt < 0 ||
      !isCollaborationPointer(item.pointer)
    )
      return null;
    participants.push({
      sessionId: item.sessionId,
      userId: item.userId,
      displayName: item.displayName,
      state: item.state,
      selection: item.selection,
      activeAt: item.activeAt,
      pointer: item.pointer,
    });
  }
  return participants;
}
