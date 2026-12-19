import { env } from "cloudflare:workers";
import type {
  GatewayMessage,
  PlatformGatewayMessage,
} from "@kiji-kinetics/control-api";
import { isRecord } from "@kiji-kinetics/std";

import type { SimulatedGateway } from "./device-fleet-support";

/**
 * The real shop gateway behind a journey's socket. The node side
 * (`tests/shop-gateway-adapters.ts`) runs `shop-gateway relay` with the device
 * beside it (the cobot controller simulator, or a LoRaWAN broker); this side
 * carries each message between the relay and a `SimulatedGateway` socket.
 * The relay decides every answer.
 */

/** One request to the node side, such as `relay/send` or `lorawan/uplink`. */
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

/**
 * Pumps messages between one socket and the relay: each Platform message
 * goes to the relay's input, and each relay message goes to the socket.
 * `fromRelay` keeps every relay message in order.
 */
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

  /** One message to the relay, after the messages before it. */
  toRelay(message: unknown): Promise<unknown> {
    this.#forward = this.#forward.then(() =>
      shopGatewayAdapter("relay/send", this.home, { message }),
    );
    return this.#forward;
  }

  /** Resolves when the relay's input holds each Platform message so far. */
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
