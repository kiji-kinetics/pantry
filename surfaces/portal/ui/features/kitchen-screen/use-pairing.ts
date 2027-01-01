import type { ScreenPairing } from "@kiji-kinetics/control-api/portal/screen-pairing";
import React from "react";
import { collectSession, openPairing } from "./requests";

const COLLECT_EVERY_MS = 3_000;
const AGAIN_MS = 10_000;
const LIMIT_AGAIN_MS = 60_000;

export type PairingState =
  | Readonly<{ kind: "opening" | "limit" | "no_answer" }>
  | Readonly<{ kind: "shows_code"; pairing: ScreenPairing }>;

export function usePairing(paired: () => void): PairingState {
  const [state, setState] = React.useState<PairingState>({ kind: "opening" });
  const done = React.useRef(paired);
  done.current = paired;
  React.useEffect(() => {
    const stop = new AbortController();
    void pair(stop.signal, setState).then((collected) => {
      if (collected) done.current();
    });
    return () => stop.abort();
  }, []);
  return state;
}

async function pair(
  signal: AbortSignal,
  show: (state: PairingState) => void,
): Promise<boolean> {
  while (!signal.aborted) {
    const opened = await openPairing(signal);
    if (signal.aborted) return false;
    if (opened.kind !== "opened") {
      show(opened);
      await wait(opened.kind === "limit" ? LIMIT_AGAIN_MS : AGAIN_MS, signal);
      continue;
    }
    const { pairing } = opened;
    show({ kind: "shows_code", pairing });
    while (!signal.aborted && Date.now() < pairing.expiresAt) {
      await wait(COLLECT_EVERY_MS, signal);
      const collected = await collectSession(pairing, signal);
      if (signal.aborted) return false;
      if (collected === "paired") return true;
      if (collected === "expired") break;
    }
  }
  return false;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const timer = window.setTimeout(done, ms);
    signal.addEventListener("abort", () => {
      window.clearTimeout(timer);
      done();
    });
  });
}
