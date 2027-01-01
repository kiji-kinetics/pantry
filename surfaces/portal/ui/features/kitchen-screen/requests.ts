import {
  parseScreenPairing,
  type ScreenPairing,
} from "@kiji-kinetics/control-api/portal/screen-pairing";
import {
  controlRefusal,
  controlSignal,
} from "@kiji-kinetics/control/portal/control-client";
import { isRecord } from "@kiji-kinetics/std";

const PAIRINGS = "/v1/control/shared-screen/pairings";

export type OpenedPairing =
  | Readonly<{ kind: "opened"; pairing: ScreenPairing }>
  | Readonly<{ kind: "limit" }>
  | Readonly<{ kind: "no_answer" }>;

export async function openPairing(signal: AbortSignal): Promise<OpenedPairing> {
  try {
    const pairing = parseScreenPairing(
      await controlSignal(PAIRINGS, {}, signal),
    );
    return pairing === null
      ? { kind: "no_answer" }
      : { kind: "opened", pairing };
  } catch (error) {
    return {
      kind: controlRefusal(error)?.status === 429 ? "limit" : "no_answer",
    };
  }
}

export type CollectedSession = "paired" | "waiting" | "expired";

export async function collectSession(
  { pairingId, secret }: ScreenPairing,
  signal: AbortSignal,
): Promise<CollectedSession> {
  try {
    const collected = await controlSignal(
      `${PAIRINGS}/${encodeURIComponent(pairingId)}/session`,
      {},
      signal,
      secret,
    );
    return isRecord(collected) && collected.state === "paired"
      ? "paired"
      : "waiting";
  } catch (error) {
    const status = controlRefusal(error)?.status;
    return status === 401 || status === 404 ? "expired" : "waiting";
  }
}
