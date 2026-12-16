import { expect } from "vitest";
import {
  parseDeviceActivity,
  type KitchenDeviceView,
} from "@kiji-kinetics/control-api";

import type { IssuedControlSession } from "@kiji-kinetics/tenancy/data/control-plane";

import {
  connectGateway,
  controlBase,
  credentialOf,
  enrollGateway,
  readDeviceList,
  requireKitchenDevice,
  send,
  startGateway,
} from "./device-fleet-support";
import { GatewayRelayPump, shopGatewayAdapter } from "./gateway-relay-support";

type Session = Readonly<{ session: IssuedControlSession }>;

/**
 * The real shop gateway with `sensors.json` and its broker in the relay
 * folder `home`, enrolled for the Organisation and connected: it answers
 * after Pantry's welcome.
 */
export async function startSensorGateway(
  organisationId: string,
  owner: Session,
  home: string,
  sensors: Record<string, unknown>,
) {
  await shopGatewayAdapter("sensors/start", home, { sensors });
  const started = await startGateway(
    organisationId,
    owner.session,
    "Kitchen gateway",
  );
  const gateway = await connectGateway(
    await credentialOf(
      await enrollGateway(organisationId, started.gatewayId, started.code),
    ),
  );
  const pump = new GatewayRelayPump(gateway, home);
  await expect
    .poll(() => gateway.received.some((item) => item.type === "welcome"), {
      timeout: 20_000,
    })
    .toBe(true);
  return { gateway, pump };
}

/**
 * The owner confirms each waiting sensor, after a check of its model and
 * serial. Returns each device id by name.
 */
export async function confirmSensors(
  organisationId: string,
  owner: Session,
  sensors: readonly (readonly [
    name: string,
    serial: string,
    model: string,
    stationId: string,
  ])[],
): Promise<Record<string, string>> {
  const pending = await readDeviceList(organisationId, owner.session);
  const confirmed: Record<string, string> = {};
  for (const [name, serial, model, stationId] of sensors) {
    const device = requireKitchenDevice(pending, name);
    expect(device).toMatchObject({ hardware: "other", model, serial });
    const answer = await send(
      `${controlBase(organisationId)}/devices/${device.deviceId}/confirm`,
      owner.session,
      "POST",
      { name, stationId },
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    confirmed[name] = device.deviceId;
  }
  return confirmed;
}

/**
 * What a person sees of the confirmed sensors: a device's row, and its latest
 * value of each measure ("21.5 °C").
 */
export function sensorReads(
  organisationId: string,
  staff: Session,
  confirmed: Record<string, string>,
) {
  return {
    device: async (name: string): Promise<KitchenDeviceView> =>
      requireKitchenDevice(
        await readDeviceList(organisationId, staff.session),
        name,
      ),
    latest: async (name: string): Promise<Record<string, string>> => {
      const answer = await send(
        `${controlBase(organisationId)}/devices/${confirmed[name]}/activity`,
        staff.session,
        "GET",
      );
      const activity = parseDeviceActivity(answer.body);
      if (activity === null) throw new Error(JSON.stringify(answer.body));
      const values: Record<string, string> = {};
      for (const sample of [...activity.samples].reverse())
        values[sample.name] = `${sample.value} ${sample.unit}`;
      return values;
    },
  };
}
