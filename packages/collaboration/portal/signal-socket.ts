import { SocketLiveness, type SocketPings } from "./socket-liveness";

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_LIMIT_MS = 30_000;
/** The server closed the socket because the page's access ended. */
const ACCESS_REVOKED_CODE = 4403;

type SignalSocketEvents = Readonly<{
  /** A frame that is not a pong. */
  signal: (data: unknown) => void;
  /** The socket opened: the page reads once what it missed. */
  connected: () => void;
  /** The socket is up, or it is down and the page polls instead. */
  live: (live: boolean) => void;
  /** The server sent something, a pong included. */
  answered?: () => void;
}>;

/**
 * A page's signal socket. The server sends a signal after a write that changes
 * what the page shows; a signal carries no content, so the page reads through
 * its checked routes. The socket opens again after a loss, with growing
 * delays, and it stays closed when the page's access ended.
 */
export class SignalSocket {
  readonly #url: string;
  readonly #events: SignalSocketEvents;
  readonly #pings: SocketPings | undefined;
  #socket: WebSocket | null = null;
  #live = false;
  #liveness: SocketLiveness | null = null;
  #attempts = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #disposed = false;

  constructor(path: string, events: SignalSocketEvents, pings?: SocketPings) {
    const url = new URL(path, window.location.origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    this.#url = url.href;
    this.#events = events;
    this.#pings = pings;
    this.#connect();
  }

  live(): boolean {
    return this.#live;
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
    const socket = this.#drop();
    socket?.close();
  }

  #connect(): void {
    this.#timer = null;
    if (this.#disposed) return;
    const socket = new WebSocket(this.#url);
    this.#socket = socket;
    socket.addEventListener("open", this.#opened.bind(this, socket));
    socket.addEventListener("message", this.#received.bind(this, socket));
    socket.addEventListener("close", this.#closed.bind(this, socket));
    socket.addEventListener("error", this.#lost.bind(this, socket));
  }

  #opened(socket: WebSocket): void {
    if (this.#socket !== socket) return;
    this.#attempts = 0;
    this.#setLive(true);
    this.#liveness?.stop();
    this.#liveness = new SocketLiveness(
      socket,
      this.#lost.bind(this, socket),
      this.#pings,
    );
    this.#events.answered?.();
    this.#events.connected();
  }

  #received(socket: WebSocket, event: MessageEvent): void {
    if (this.#socket !== socket) return;
    this.#events.answered?.();
    if (this.#liveness?.received(event.data) === true) return;
    this.#events.signal(event.data);
  }

  #closed(socket: WebSocket, event: CloseEvent): void {
    // Without access the page polls, and its reads show the refusal.
    if (this.#socket === socket && event.code === ACCESS_REVOKED_CODE)
      this.#disposed = true;
    this.#lost(socket);
  }

  #lost(socket: WebSocket): void {
    if (this.#socket !== socket) return;
    this.#drop();
    socket.close();
    if (this.#disposed) return;
    const delay = Math.min(
      RECONNECT_LIMIT_MS,
      RECONNECT_BASE_MS * 2 ** this.#attempts,
    );
    this.#attempts += 1;
    this.#timer = setTimeout(
      this.#connect.bind(this),
      delay / 2 + Math.random() * (delay / 2),
    );
  }

  /** Forgets the socket, which then changes nothing more. */
  #drop(): WebSocket | null {
    const socket = this.#socket;
    this.#socket = null;
    this.#liveness?.stop();
    this.#liveness = null;
    this.#setLive(false);
    return socket;
  }

  #setLive(live: boolean): void {
    if (this.#live === live) return;
    this.#live = live;
    this.#events.live(live);
  }
}
