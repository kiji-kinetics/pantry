export {
  parseYjsEncoding,
  type EncodedValue,
  type ParsedYjsEncoding,
  type YjsEncodingKind,
  type YjsEncodingResult,
} from "./yjs-encoding.ts";
export {
  checkDocumentSize,
  defineSharedDoc,
  defineSharedEncoding,
  sharedDocFailure,
  sharedDocSuccess,
  type SharedDocEncoding,
  type SharedDocError,
  type SharedDocResult,
} from "./shared-doc.ts";
export {
  definePlainTextDoc,
  hasOnlyPlainTextStructs,
  type PlainTextDocError,
} from "./plain-text-doc.ts";
export {
  RelativeTextSelection,
  captureTextPresenceSelection,
  resolveTextPresenceSelection,
  type TextPresenceSelection,
  type TextSelectionDirection,
  type TextSelectionRange,
} from "./text-selection.ts";
export {
  COLLABORATION_FRAME_LIMIT,
  COLLABORATION_PING,
  COLLABORATION_PING_INTERVAL_MS,
  COLLABORATION_POINTER_ANCHOR_QUERY,
  COLLABORATION_SIGNALS_QUERY,
  COLLABORATION_POINTER_IDLE_MS,
  COLLABORATION_PONG,
  COLLABORATION_PONG_TIMEOUT_MS,
  COLLABORATION_SOCKET_LIMIT,
  decodeProtocolBytes,
  encodeProtocolBytes,
  encodeProtocolFrame,
  hasExactMessageFields,
  DRAFT_EDIT_ID_PATTERN,
  isCollaborationOperationId,
  isCollaborationPointer,
  isCollaborationPointerPosition,
  isCollaborationPresenceState,
  isShortProtocolText,
  isTextPresenceSelection,
  parseProtocolFrame,
  snapshotFrameLimit,
  type CollaborationParticipant,
  type CollaborationPointer,
  type CollaborationPointerAnchor,
  type CollaborationPointerPosition,
  type CollaborationPresenceState,
} from "./wire.ts";
export {
  hasValidPlainTextShape,
  normalizePlainText,
  replaceUniquePassage,
  splicePlainText,
  type TextInputRange,
} from "./plain-text.ts";
export {
  COLLABORATION_AGENT_DRAFT_TEXT_LIMIT,
  COLLABORATION_AGENT_ACTION_ELEMENTS,
  COLLABORATION_AGENT_COLOR_KEYS,
  COLLABORATION_AGENT_COLORS,
  isCollaborationAgentAction,
  type CollaborationAgent,
  type CollaborationAgentAction,
  type CollaborationAgentActivity,
  type CollaborationAgentColor,
  type CollaborationAgentColorKey,
} from "./agent-presence.ts";
export type { PresenceClientMessage } from "./presence-frames.ts";
export {
  createPresenceProtocol,
  type PresenceFailureCode,
  type PresenceProtocol,
  type PresenceRoomClientMessage,
} from "./presence-protocol.ts";
export {
  type SyncClientMessage,
  type SyncFailureCode,
  type SyncMessageFields,
  type SyncServerMessage,
} from "./sync-protocol.ts";
export type { TextCollaborationServerMessage } from "./text-collaboration.ts";
