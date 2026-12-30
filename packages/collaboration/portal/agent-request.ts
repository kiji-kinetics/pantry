import React from "react";

type ChatAgentRequest = Readonly<{
  sessionId: string;
  latestLine: string | null;
  stopping: boolean;
  stop: () => void;
}>;

let current: ChatAgentRequest | null = null;
const listeners = new Set<() => void>();

export function setChatAgentRequest(next: ChatAgentRequest | null): void {
  if (
    next?.sessionId === current?.sessionId &&
    next?.latestLine === current?.latestLine &&
    next?.stopping === current?.stopping
  )
    return;
  current = next;
  for (const listener of listeners) listener();
}

export function useChatAgentRequest(): ChatAgentRequest | null {
  return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): ChatAgentRequest | null {
  return current;
}
