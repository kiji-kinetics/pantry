import {
  parseChatSignal,
  SURFACE_EFFECT_SIGNAL,
  type ChatSignal,
} from "@kiji-kinetics/control-api";
import { SignalSocket } from "@kiji-kinetics/collaboration/portal/signal-socket";
import {
  announceSurfaceEffect,
  setSurfaceSignalsLive,
} from "@kiji-kinetics/ui/features/surface-effect-signals";

/**
 * The chat page's signal socket. While the socket is down, `live()` is false
 * and the page polls instead. After each connection, `connected` runs, so the
 * page reads once what it missed.
 */
export class ChatSignalSocket {
  readonly #socket: SignalSocket;

  constructor(
    organisationId: string,
    signal: (signal: ChatSignal) => void,
    connected: () => void,
  ) {
    this.#socket = new SignalSocket(
      `/v1/control/organisations/${encodeURIComponent(organisationId)}/chat/signals`,
      {
        signal: (data) => {
          const parsed = parseChatSignal(data);
          // A browser command goes to the Kitchen bridge, not to the page.
          if (parsed?.kind === SURFACE_EFFECT_SIGNAL) announceSurfaceEffect();
          else if (parsed !== null) signal(parsed);
        },
        connected,
        live: setSurfaceSignalsLive.bind(null, this),
      },
    );
  }

  live(): boolean {
    return this.#socket.live();
  }

  dispose(): void {
    this.#socket.dispose();
  }
}
