import {
  COLLABORATION_PING,
  COLLABORATION_PING_INTERVAL_MS,
  COLLABORATION_PONG,
  COLLABORATION_PONG_TIMEOUT_MS,
} from "@kiji-kinetics/collaboration";

export type SocketPings = Readonly<{ everyMs: number; timeoutMs: number }>;

const USUAL_PINGS: SocketPings = {
  everyMs: COLLABORATION_PING_INTERVAL_MS,
  timeoutMs: COLLABORATION_PONG_TIMEOUT_MS,
};

export class SocketLiveness {
  readonly #socket: WebSocket;
  readonly #lost: () => void;
  readonly #timeoutMs: number;
  readonly #timer: ReturnType<typeof setInterval>;
  #answeredAt = Date.now();

  constructor(socket: WebSocket, lost: () => void, pings: SocketPings = USUAL_PINGS) {
    this.#socket = socket;
    this.#lost = lost;
    this.#timeoutMs = pings.timeoutMs;
    this.#timer = setInterval(this.#tick.bind(this), pings.everyMs);
  }

  received(data: unknown): boolean {
    this.#answeredAt = Date.now();
    return data === COLLABORATION_PONG;
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  #tick(): void {
    if (Date.now() - this.#answeredAt > this.#timeoutMs) {
      this.stop();
      this.#lost();
      return;
    }
    if (this.#socket.readyState === WebSocket.OPEN) this.#socket.send(COLLABORATION_PING);
  }
}
