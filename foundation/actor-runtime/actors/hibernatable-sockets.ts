import {
  sha256Hex,
  SOCKET_PING,
  SOCKET_PONG,
  SOCKET_PRESENCE_EXPIRY_MS,
} from "@kiji-kinetics/std";

const ATTACHMENT_LIMIT_BYTES = 16_384;

export const SOCKET_SWEEP_INTERVAL_MS = 300_000;

export const SOCKET_SILENCE_LIMIT_MS = SOCKET_PRESENCE_EXPIRY_MS;

export const SOCKET_MOVED = { code: 1012, reason: "organisation_moved" };

export function installSocketAutoResponse(ctx: DurableObjectState): void {
  if (typeof WebSocketRequestResponsePair !== "function") return;
  ctx.setWebSocketAutoResponse(
    new WebSocketRequestResponsePair(SOCKET_PING, SOCKET_PONG),
  );
}

export async function socketRouteTag(
  kind: string,
  key: string,
): Promise<string> {
  return `${kind}:${(await sha256Hex(key)).slice(0, 32)}`;
}

const acceptedServers = new WeakMap<Response, WebSocket>();

export function acceptSocket(
  ctx: DurableObjectState,
  tags: string | readonly string[],
  attachment: unknown,
): Response | null {
  if (
    new TextEncoder().encode(JSON.stringify(attachment)).byteLength >
    ATTACHMENT_LIMIT_BYTES
  )
    return null;
  const pair = new WebSocketPair();
  ctx.acceptWebSocket(pair[1], typeof tags === "string" ? [tags] : [...tags]);
  try {
    pair[1].serializeAttachment(attachment);
  } catch {
    closeSocket(pair[1], 1011, "attachment_refused");
    return null;
  }
  const response = new Response(null, { status: 101, webSocket: pair[0] });
  acceptedServers.set(response, pair[1]);
  return response;
}

export function acceptedSocket(response: Response): boolean {
  return acceptedServers.has(response);
}

export function closeAcceptedSocket(response: Response, reason: string): void {
  const server = acceptedServers.get(response);
  if (server === undefined) return;
  acceptedServers.delete(response);
  closeSocket(server, 1011, reason);
}

export function closeSocket(
  socket: WebSocket,
  code: number,
  reason: string,
): void {
  try {
    socket.close(code, reason);
  } catch {}
}

export function closeAllSockets(ctx: DurableObjectState): void {
  for (const socket of ctx.getWebSockets())
    closeSocket(socket, SOCKET_MOVED.code, SOCKET_MOVED.reason);
}

export function openSockets(
  ctx: DurableObjectState,
  tag?: string,
): WebSocket[] {
  return ctx.getWebSockets(tag).filter(isOpen);
}

function isOpen(socket: WebSocket): boolean {
  return socket.readyState === WebSocket.OPEN;
}

export function socketLastSeenAt(
  ctx: DurableObjectState,
  socket: WebSocket,
  lastMessageAt: number,
): number {
  const answered = ctx.getWebSocketAutoResponseTimestamp(socket);
  return Math.max(lastMessageAt, answered === null ? 0 : answered.getTime());
}

export function createSocketSweepSchema(sql: SqlStorage): void {
  sql.exec(
    `CREATE TABLE IF NOT EXISTS hibernatable_socket_sweep (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      due_at INTEGER NOT NULL CHECK (due_at >= 0)
    )`,
  );
}

export function scheduleSocketSweep(
  sql: SqlStorage,
  now: number,
  interval: number,
): void {
  sql.exec(
    `INSERT INTO hibernatable_socket_sweep (singleton, due_at) VALUES (1, ?)
     ON CONFLICT (singleton) DO UPDATE SET due_at = min(due_at, excluded.due_at)`,
    now + interval,
  );
}

export function readSocketSweepDueAt(sql: SqlStorage): number | null {
  const row = sql
    .exec<{
      due_at: number;
    }>("SELECT due_at FROM hibernatable_socket_sweep WHERE singleton = 1")
    .toArray()[0];
  return row === undefined ? null : row.due_at;
}

export function finishSocketSweep(
  sql: SqlStorage,
  now: number,
  interval: number | null,
): void {
  if (interval === null) {
    sql.exec("DELETE FROM hibernatable_socket_sweep");
    return;
  }
  sql.exec(
    `INSERT INTO hibernatable_socket_sweep (singleton, due_at) VALUES (1, ?)
     ON CONFLICT (singleton) DO UPDATE SET due_at = excluded.due_at`,
    now + interval,
  );
}
