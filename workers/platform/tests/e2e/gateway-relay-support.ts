import { env } from "cloudflare:workers";
import type {
  GatewayMessage,
  PlatformGatewayMessage,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import type { SimulatedGateway } from "./device-fleet-support";

export async function shopGatewayAdapter(
  path: string,
  home: string,
  body: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const response = await env.SHOP_GATEWAY_ADAPTERS.fetch(
    `http://adapters/${path}`,
    { method: "POST", body: JSON.stringify({ home, ...body }) },
  );
  const answer: unknown = await response.json();
  if (!response.ok || !isRecord(answer))
    throw new Error(`${path}: ${JSON.stringify(answer)}`);
  return answer;
}

export class GatewayRelayPump {
  readonly fromRelay: GatewayMessage[] = [];
  #forward: Promise<unknown> = Promise.resolve();
  #stopped = false;
  readonly #loop: Promise<void>;

  constructor(
    readonly gateway: SimulatedGateway,
    readonly home: string,
  ) {
    gateway.socket.addEventListener("message", (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as PlatformGatewayMessage;
      this.toRelay(message);
    });
    this.#loop = this.#pump();
  }

  toRelay(message: unknown): Promise<unknown> {
    this.#forward = this.#forward.then(() =>
      shopGatewayAdapter("relay/send", this.home, { message }),
    );
    return this.#forward;
  }

  async forwarded(): Promise<void> {
    await this.#forward;
  }

  async #pump(): Promise<void> {
    while (!this.#stopped) {
      const { messages } = await shopGatewayAdapter("relay/drain", this.home, {
        waitMs: 100,
      });
      for (const message of messages as GatewayMessage[]) {
        this.fromRelay.push(message);
        if (this.gateway.socket.readyState === WebSocket.OPEN)
          this.gateway.send(message);
      }
    }
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    await this.#forward;
    await this.#loop;
  }
}
