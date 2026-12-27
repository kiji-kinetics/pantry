import type { TextPresenceSelection } from "./text-selection.ts";
import {
  decodeBase64Url,
  isRecord,
  SOCKET_PING,
  SOCKET_PONG,
} from "@kiji-kinetics/std";
export const COLLABORATION_FRAME_LIMIT = 384 * 1024;
export const COLLABORATION_SOCKET_LIMIT = 20;
// The socket liveness frames of `@kiji-kinetics/std`: the Actor's runtime
// answers the ping without waking the Actor.
export const COLLABORATION_PING = SOCKET_PING;
export const COLLABORATION_PONG = SOCKET_PONG;
export const COLLABORATION_PING_INTERVAL_MS = 30_000;
export const COLLABORATION_PONG_TIMEOUT_MS = 75_000;
export const COLLABORATION_POINTER_IDLE_MS = 5_000;

/**
 * The frame limit of a document whose full snapshot and state vector travel
 * together as base64 in one frame.
 */
export function snapshotFrameLimit(
  snapshotLimit: number,
  stateVectorLimit: number,
): number {
  return (
    4 * (Math.ceil(snapshotLimit / 3) + Math.ceil(stateVectorLimit / 3)) + 1024
  );
}

export type CollaborationPresenceState = "viewing" | "editing";
export type CollaborationPointerPosition = Readonly<{ x: number; y: number }>;
/**
 * What a pointer is over, in the words of its page: on a sheet, the key of a
 * cell. The position is then a place inside that element, so that the pointer
 * lands on the same cell of a window of another size. The room keeps the text
 * and does not read it.
 */
export type CollaborationPointerAnchor = string;
const COLLABORATION_POINTER_ANCHOR_LIMIT = 256;
export type CollaborationPointer = Readonly<{
  position: CollaborationPointerPosition;
  updatedAt: number;
  anchor?: CollaborationPointerAnchor;
}>;
/**
 * The query of a socket URL whose page reads a pointer with an `anchor`. A
 * page of an older bundle refuses a pointer with a third key, so a room sends
 * the anchor only to a socket that opened with this query (Plan 111).
 */
export const COLLABORATION_POINTER_ANCHOR_QUERY = "pointerAnchor";
/**
 * The query of a socket URL whose page reads the signals of its sync
 * protocol, such as `changed` of the Costs room. A page of an older bundle
 * refuses a kind that it does not know and reconnects, so a document room
 * sends a signal only to a socket that opened with this query.
 */
export const COLLABORATION_SIGNALS_QUERY = "signals";
export type CollaborationParticipant<Selection> = Readonly<{
  sessionId: string;
  userId: string;
  displayName: string;
  state: CollaborationPresenceState;
  selection: Selection | null;
  activeAt: number;
  pointer: CollaborationPointer | null;
}>;

export function encodeProtocolFrame(
  protocolVersion: string,
  value: Readonly<Record<string, unknown>>,
): string {
  return JSON.stringify({ protocolVersion, ...value });
}

export function parseProtocolFrame(
  frame: unknown,
  protocolVersion: string,
  frameLimit = COLLABORATION_FRAME_LIMIT,
): Record<string, unknown> | null {
  if (
    typeof frame !== "string" ||
    frame.length > frameLimit ||
    new TextEncoder().encode(frame).byteLength > frameLimit
  ) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(frame);
    return isRecord(parsed) && parsed.protocolVersion === protocolVersion
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export function hasExactMessageFields(
  value: Record<string, unknown>,
  ...payloadFields: string[]
): boolean {
  return (
    Object.keys(value).length === payloadFields.length + 2 &&
    payloadFields.every(Object.hasOwn.bind(null, value))
  );
}

export function encodeProtocolBytes(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

export function decodeProtocolBytes(value: unknown): Uint8Array | null {
  if (typeof value !== "string") return null;
  const bytes = decodeBase64Url(value);
  return bytes !== null && encodeProtocolBytes(bytes) === value ? bytes : null;
}

export function isShortProtocolText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256;
}

/**
 * The id of the record of one change that an operation made in a draft:
 * `edit_` and 32 hex characters. The undo of the change takes it (FND-10).
 */
export const DRAFT_EDIT_ID_PATTERN = "^edit_[0-9a-f]{32}$";

export function isCollaborationOperationId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/u.test(value);
}

export function isCollaborationPresenceState(
  value: unknown,
): value is CollaborationPresenceState {
  return value === "viewing" || value === "editing";
}

export function isCollaborationPointerPosition(
  value: unknown,
): value is CollaborationPointerPosition | null {
  return (
    value === null ||
    (isRecord(value) &&
      Object.keys(value).length === 2 &&
      isUnitCoordinate(value.x) &&
      isUnitCoordinate(value.y))
  );
}

export function isCollaborationPointerAnchor(
  value: unknown,
): value is CollaborationPointerAnchor {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= COLLABORATION_POINTER_ANCHOR_LIMIT
  );
}

export function isCollaborationPointer(
  value: unknown,
): value is CollaborationPointer | null {
  return (
    value === null ||
    (isRecord(value) &&
      (Object.keys(value).length === 2 ||
        (Object.keys(value).length === 3 &&
          isCollaborationPointerAnchor(value.anchor))) &&
      value.position !== null &&
      isCollaborationPointerPosition(value.position) &&
      typeof value.updatedAt === "number" &&
      Number.isSafeInteger(value.updatedAt) &&
      value.updatedAt >= 0)
  );
}

export function isTextPresenceSelection(
  value: unknown,
): value is TextPresenceSelection | null {
  return (
    value === null ||
    (isRecord(value) &&
      Object.keys(value).length === 3 &&
      isRelativePositionBytes(value.start) &&
      isRelativePositionBytes(value.end) &&
      (value.direction === "forward" ||
        value.direction === "backward" ||
        value.direction === "none"))
  );
}

function isUnitCoordinate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  );
}

function isRelativePositionBytes(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 128 &&
    value.every(isPositionByte)
  );
}

function isPositionByte(value: unknown): boolean {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 255
  );
}
