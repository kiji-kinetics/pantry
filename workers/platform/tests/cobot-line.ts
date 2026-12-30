import { once } from "node:events";
import {
  connect,
  createServer,
  type AddressInfo,
  type Server,
  type Socket,
} from "node:net";
import { createInterface } from "node:readline";

export class CobotLine {
  damagedHellos = 0;
  #damagesHello = false;
  readonly #sockets = new Set<Socket>();

  private constructor(
    readonly port: number,
    readonly server: Server,
  ) {}

  static async open(controllerPort: number): Promise<CobotLine> {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const line = new CobotLine((server.address() as AddressInfo).port, server);
    server.on("connection", (gateway) => line.#join(gateway, controllerPort));
    return line;
  }

  damageHello(damages: boolean): void {
    this.#damagesHello = damages;
    if (damages) this.#drop();
  }

  stop(): void {
    this.server.close();
    this.#drop();
  }

  #drop(): void {
    for (const socket of this.#sockets) socket.destroy();
  }

  #join(gateway: Socket, controllerPort: number): void {
    const controller = connect(controllerPort, "127.0.0.1");
    for (const [socket, other] of [
      [gateway, controller],
      [controller, gateway],
    ] as const) {
      this.#sockets.add(socket);
      socket.on("error", () => undefined);
      socket.on("close", () => {
        this.#sockets.delete(socket);
        other.destroy();
      });
    }
    gateway.pipe(controller);
    createInterface({ input: controller }).on("line", (text) => {
      const damaged = this.#damagesHello && text.includes('"event":"hello"');
      if (damaged) this.damagedHellos += 1;
      gateway.write(damaged ? "{\n" : `${text}\n`);
    });
  }
}
