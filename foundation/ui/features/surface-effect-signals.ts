const listeners = new Set<() => void>();
const liveSockets = new Set<object>();

export function announceSurfaceEffect(): void {
  for (const listener of listeners) listener();
}

export function subscribeSurfaceEffects(listener: () => void): () => void {
  listeners.add(listener);
  return unsubscribeSurfaceEffects.bind(null, listener);
}

function unsubscribeSurfaceEffects(listener: () => void): void {
  listeners.delete(listener);
}

export function setSurfaceSignalsLive(socket: object, live: boolean): void {
  if (live) liveSockets.add(socket);
  else liveSockets.delete(socket);
}

export function surfaceSignalsLive(): boolean {
  return liveSockets.size > 0;
}
