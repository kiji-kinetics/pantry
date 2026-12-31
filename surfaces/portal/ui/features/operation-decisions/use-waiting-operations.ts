import {
  DECISION_SOCKET_SUFFIX,
  isDecisionSignal,
  type PendingOperation,
} from "@kiji-kinetics/control-api";
import { gathered } from "@kiji-kinetics/collaboration/portal/signal-gap";
import { SignalSocket } from "@kiji-kinetics/collaboration/portal/signal-socket";
import { controlPath } from "@kiji-kinetics/control/portal/control-paths";
import { useLatestRead } from "@kiji-kinetics/ui/index";
import React from "react";
import { readWaitingOperations } from "./requests";

const CALM_READ_MS = 60_000;
const POLL_MS = 15_000;
const SIGNAL_GAP_MS = 500;

type WaitingOperations = Readonly<{
  read: ReturnType<typeof useLatestRead<readonly PendingOperation[]>>["read"];
  reload: () => Promise<void>;
}>;

export function useWaitingOperations(
  organisationId: string,
  options: Readonly<{ whileHidden?: boolean }> = {},
): WaitingOperations {
  const visible = React.useSyncExternalStore(onVisibility, isVisible);
  const listening = visible || options.whileHidden === true;
  const [live, setLive] = React.useState(false);
  const [changes, changed] = React.useReducer(countUp, 0);

  React.useEffect(() => {
    if (!listening) return undefined;
    const read = gathered(changed, SIGNAL_GAP_MS);
    const socket = new SignalSocket(
      controlPath(organisationId, DECISION_SOCKET_SUFFIX),
      {
        signal: (data) => {
          if (isDecisionSignal(data)) read.call();
        },
        connected: read.call,
        live: setLive,
      },
    );
    return () => {
      socket.dispose();
      read.stop();
      setLive(false);
    };
  }, [organisationId, listening]);

  const readWaiting = React.useCallback(
    (signal: AbortSignal) => readWaitingOperations(organisationId, signal),
    [organisationId],
  );
  const { read, reload } = useLatestRead(readWaiting, {
    everyMs: !listening ? undefined : live ? CALM_READ_MS : POLL_MS,
    reloadOn: changes,
  });
  return { read, reload };
}

function countUp(count: number): number {
  return count + 1;
}

function isVisible(): boolean {
  return !document.hidden;
}

function onVisibility(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
}
