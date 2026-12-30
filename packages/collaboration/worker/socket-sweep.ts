import {
  SOCKET_SILENCE_LIMIT_MS,
  SOCKET_SWEEP_INTERVAL_MS,
  openSockets,
} from "@kiji-kinetics/actor-runtime/actors/hibernatable-sockets";
import { newRequestId } from "@kiji-kinetics/kernel/ids";
import { traceWarn } from "@kiji-kinetics/kernel/observability";
import { errorMessage } from "@kiji-kinetics/std";
import { collaborationSocketRoute } from "./collaboration-room";

export async function sweepSafely(
  name: string,
  sweep: () => Promise<void>,
): Promise<void> {
  try {
    await sweep();
  } catch (error) {
    traceWarn("organisation.socket_sweep_failed", {
      requestId: newRequestId(),
      sweep: name,
      detail: errorMessage(error),
    });
  }
}

export function socketSweepInterval(ctx: DurableObjectState): number | null {
  const sockets = openSockets(ctx);
  if (sockets.length === 0) return null;
  const rooms = new Set<string>();
  for (const socket of sockets) {
    const route = collaborationSocketRoute(socket.deserializeAttachment());
    if (route === null) continue;
    const key = JSON.stringify([route.kind, route.key]);
    if (rooms.has(key)) return SOCKET_SILENCE_LIMIT_MS;
    rooms.add(key);
  }
  return SOCKET_SWEEP_INTERVAL_MS;
}
