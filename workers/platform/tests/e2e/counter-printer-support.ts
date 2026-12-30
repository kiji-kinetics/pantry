import { expect } from "vitest";
import type {
  GatewayMessage,
  PlatformGatewayMessage,
} from "@kiji-kinetics/control-api";
import type { OrganisationId } from "@kiji-kinetics/kernel/ids";
import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  connectGateway,
  controlBase,
  credentialOf,
  deviceCommand,
  enrollGateway,
  found,
  helloAndWait,
  readDeviceList,
  requireKitchenDevice,
  send,
  type SimulatedGateway,
} from "./device-fleet-support";
import { shopGatewayAdapter } from "./gateway-relay-support";

/**
 * The receipt printer of a counter, for the Register journeys. The socket only
 * carries messages: each print or drawer task goes to the real gateway program
 * (`shop-gateway answer`), whose journal and simulated printer decide what
 * prints. `home` names the program's own folder of a journey.
 */

export const PRINTER = "printer-1";
export const PRINTER_NAME = "Counter printer";
/** The printer with its drawer, as the gateway finds it. */
export const COUNTER_PRINTER = found(PRINTER, PRINTER_NAME, {
  kind: "receipt_printer",
  model: "Simulated mC-Print3",
  capabilities: [
    { id: "print_receipt", label: "Print a receipt", revision: 1 },
    { id: "cash_drawer", label: "Open the cash drawer", revision: 1 },
  ],
});

type PrinterStatus = "ready" | "offline" | "paper_out" | "cover_open";

/**
 * A gateway at this counter reports a receipt printer with a drawer, and the
 * owner confirms it on the Devices page.
 */
export async function openCounterPrinter(
  shop: Readonly<{
    organisationId: OrganisationId;
    locationId: string;
    owner: IssuedControlSession;
  }>,
  home: string,
): Promise<Readonly<{ relay: GatewayRelay; credential: string }>> {
  const base = controlBase(shop.organisationId);
  const started = await send(`${base}/devices/gateways`, shop.owner, "POST", {
    name: "Counter gateway",
    locationId: shop.locationId,
  });
  expect(started.status, JSON.stringify(started.body)).toBe(201);
  const { gatewayId, code } = started.body as {
    gatewayId: string;
    code: string;
  };
  const credential = await credentialOf(
    await enrollGateway(shop.organisationId, gatewayId, code),
  );
  const relay = new GatewayRelay(await connectGateway(credential), home);
  await helloAndWait(relay.gateway, [COUNTER_PRINTER]);
  const pending = requireKitchenDevice(
    await readDeviceList(shop.organisationId, shop.owner),
    PRINTER_NAME,
  );
  expect(pending.hardware).toBe("receipt_printer");
  const confirmed = await deviceCommand(
    base,
    shop.owner,
    pending.deviceId,
    "confirm",
    { name: PRINTER_NAME, stationId: "station_bar" },
  );
  expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
  return { relay, credential };
}

/**
 * Carries the Platform's printer tasks to the real gateway program and its
 * answers back. With `dropAfterNextPrint`, the socket closes after the
 * program printed, before its answer reaches the Platform.
 */
export class GatewayRelay {
  status: PrinterStatus = "ready";
  dropAfterNextPrint = false;

  constructor(
    readonly gateway: SimulatedGateway,
    readonly home: string,
  ) {
    gateway.socket.addEventListener("message", (event: MessageEvent) => {
      const message = JSON.parse(String(event.data)) as PlatformGatewayMessage;
      if (
        message.type === "receipt_print" ||
        message.type === "cash_drawer_kick"
      )
        void this.#answer(message);
    });
  }

  async #answer(message: PlatformGatewayMessage): Promise<void> {
    const answered = await shopGatewayAdapter("answer", this.home, {
      printers: [{ sourceKey: PRINTER, drawer: true, status: this.status }],
      message,
    });
    if (!Array.isArray(answered.answers))
      throw new Error(JSON.stringify(answered));
    if (message.type === "receipt_print" && this.dropAfterNextPrint) {
      this.dropAfterNextPrint = false;
      await this.gateway.close();
      return;
    }
    for (const answer of answered.answers)
      this.gateway.send(answer as GatewayMessage);
  }
}
