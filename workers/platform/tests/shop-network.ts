import { once } from "node:events";
import type { AddressInfo } from "node:net";

import { WebSocketServer, type WebSocket } from "ws";

/**
 * The internet between a real shop gateway (`shop-gateway run`) and Pantry.
 * The gateway dials this server as it dials Pantry, and the journey carries
 * each message on. The server decides nothing: like Cloudflare, it answers a
 * WebSocket ping itself.
 *
 * `cut` takes the internet away as a broken line does. No byte passes, a dial
 * finds nobody, and the gateway's open socket gets no close. `restore` brings
 * it back; what the gateway sent into the dead line is lost.
 */
export class ShopNetwork {
  /** The connections that the gateway opened. */
  connections = 0;
  #server: WebSocketServer | null = null;
  #line: WebSocket | null = null;
  /** The sockets that a cut left open: no byte of them is read again. */
  readonly #dead: WebSocket[] = [];
  #port = 0;

  constructor(readonly fromGateway: (message: unknown) => void) {}

  get url(): string {
    return `http://127.0.0.1:${this.#port}`;
  }

  async restore(): Promise<void> {
    if (this.#server !== null) return;
    const server = new WebSocketServer({ host: "127.0.0.1", port: this.#port });
    await once(server, "listening");
    this.#port = (server.address() as AddressInfo).port;
    this.#server = server;
    server.on("connection", (line) => {
      this.connections += 1;
      this.#line = line;
      line.on("error", () => undefined);
      line.on("message", (data) => {
        if (this.#line === line)
          this.fromGateway(JSON.parse(String(data)) as unknown);
      });
    });
  }

  cut(): void {
    if (this.#line !== null) {
      this.#line.pause();
      this.#dead.push(this.#line);
      this.#line = null;
    }
    // It stops new dials. The open socket stays, and stays silent.
    this.#server?.close();
    this.#server = null;
  }

  toGateway(message: unknown): void {
    this.#line?.send(JSON.stringify(message));
  }

  stop(): void {
    this.cut();
    for (const line of this.#dead.splice(0)) line.terminate();
  }
}
