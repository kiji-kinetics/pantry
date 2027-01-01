import {
  parseChatSignal,
  PREFERENCES_SIGNAL,
  SURFACE_EFFECT_SIGNAL,
  type ChatSignal,
} from "@kiji-kinetics/control-api";
import { SignalSocket } from "@kiji-kinetics/collaboration/portal/signal-socket";
import {
  announceSurfaceEffect,
  setSurfaceSignalsLive,
} from "@kiji-kinetics/ui/features/surface-effect-signals";
import { refreshPreferences } from "@kiji-kinetics/ui/preferences/context";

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
          if (parsed?.kind === SURFACE_EFFECT_SIGNAL) announceSurfaceEffect();
          else if (parsed?.kind === PREFERENCES_SIGNAL) refreshPreferences();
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
