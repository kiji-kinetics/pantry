import React from "react";

import {
  parseAgentPermissionRequestList,
  type AgentPermissionRequestList,
} from "@kiji-kinetics/control-api";

import {
  controlRead,
  forgetWithControlReads,
} from "@kiji-kinetics/control/portal/control-client";
import { permissionRequestsPath } from "@kiji-kinetics/control/portal/control-paths";

const lists = new Map<string, AgentPermissionRequestList>();
const listeners = new Set<() => void>();

forgetWithControlReads(() => {
  lists.clear();
  notify();
});

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshPermissionRequests(
  organisationId: string,
): Promise<void> {
  try {
    const list = parseAgentPermissionRequestList(
      await controlRead(permissionRequestsPath(organisationId)),
    );
    if (list === null) lists.delete(organisationId);
    else lists.set(organisationId, list);
  } catch {
    lists.delete(organisationId);
  }
  notify();
}

const REFRESH_MS = 60_000;

function watchPermissionRequests(organisationId: string): () => void {
  void refreshPermissionRequests(organisationId);
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible")
      void refreshPermissionRequests(organisationId);
  }, REFRESH_MS);
  return () => window.clearInterval(timer);
}

export function usePermissionRequests(
  organisationId: string,
): AgentPermissionRequestList | null {
  React.useEffect(
    () => watchPermissionRequests(organisationId),
    [organisationId],
  );
  const snapshot = (): AgentPermissionRequestList | null =>
    lists.get(organisationId) ?? null;
  return React.useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function useRequestsToDecide(organisationId: string): number | null {
  const list = usePermissionRequests(organisationId);
  if (list === null) return null;
  const count =
    (list.mayDecide ? list.requests.length : 0) + list.heldOutputs.length;
  return count === 0 ? null : count;
}
